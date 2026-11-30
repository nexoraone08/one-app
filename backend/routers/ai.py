"""AI endpoints: management assistant (streaming, real data only) and AI administrator
(parse -> plan -> confirm -> execute -> undo, fully audited)."""

import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from lib import ai, ai_admin
from lib.audit import audit
from lib.db import db
from lib.tenancy import get_ctx, require_perm
from lib.util import new_id, now_iso

router = APIRouter(prefix="/ai")


class AskIn(BaseModel):
    text: str = Field(min_length=2, max_length=1000)


class ConfirmIn(BaseModel):
    confirmation: str | None = Field(default=None, max_length=200)


@router.get("/assistant/history")
async def assistant_history(ctx: dict = Depends(require_perm("ai.assistant"))):
    return await ai.history(ctx, "assistant", 40)


@router.post("/assistant/ask")
async def ask(body: AskIn, ctx: dict = Depends(require_perm("ai.assistant"))):
    if "finance.view" not in ctx["perms"]:
        raise HTTPException(status_code=403, detail="O assistente gerencial exige permissão de ver o financeiro")
    await ai.consume_quota(ctx, "assistant")
    past = await ai.history(ctx, "assistant", 8)
    data = await ai.snapshot(ctx)
    system = ai.ASSISTANT_SYSTEM.format(empresa=ctx["company"]["name"], dados=json.dumps(data, ensure_ascii=False, default=str))
    convo = "\n".join(f"{'Usuário' if m['role'] == 'user' else 'Assistente'}: {m['content']}" for m in past)
    prompt = (f"Conversa anterior:\n{convo}\n\n" if convo else "") + f"Pergunta: {body.text}"
    await ai.save_message(ctx, "assistant", "user", body.text)

    async def gen():
        parts: list[str] = []
        try:
            async for chunk in ai.stream(system, f"assist-{ctx['company_id']}-{new_id()}", prompt):
                parts.append(chunk)
                yield f"data: {json.dumps({'delta': chunk})}\n\n"
        except Exception:
            yield f"data: {json.dumps({'error': 'Falha ao consultar a IA. Tente novamente.'})}\n\n"
        if parts:
            await ai.save_message(ctx, "assistant", "assistant", "".join(parts))
        yield "data: {\"done\": true}\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/admin/commands")
async def commands(ctx: dict = Depends(require_perm("ai.admin"))):
    return await db.ai_commands.find({"company_id": ctx["company_id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)


@router.post("/admin/command")
async def command(body: AskIn, ctx: dict = Depends(require_perm("ai.admin"))):
    """Staff-only, authenticated. Client messages never reach this endpoint."""
    await ai.consume_quota(ctx, "admin")
    raw = await ai.complete(ai_admin.PARSER_SYSTEM, f"admin-{ctx['company_id']}-{new_id()}", body.text)
    intent = ai.parse_json(raw)
    action, args, reply = intent.get("action"), intent.get("args") or {}, intent.get("reply") or ""
    base = {"id": new_id(), "company_id": ctx["company_id"], "user_id": ctx["user"]["user_id"],
            "user_name": ctx["user"].get("name") or ctx["user"].get("email"), "command": body.text,
            "action": action, "args": args, "reply": reply, "created_at": now_iso()}
    if action in ("query", "clarify", "reject") or action not in ai_admin.ACTIONS:
        status = {"query": "redirect_assistant", "clarify": "clarify"}.get(action, "rejected")
        doc = {**base, "status": status, "title": reply or "Comando não permitido",
               "error": None if status != "rejected" else (args.get("reason") or "Ação fora das operações autorizadas")}
        await db.ai_commands.insert_one(dict(doc))
        if status == "rejected":
            await audit(ctx, "ai.command_rejected", "ai_command", doc["id"], after={"command": body.text}, summary=f"IA recusou: {body.text[:80]}")
        return doc
    try:
        p = await ai_admin.plan(ctx, action, args)
    except HTTPException as e:
        doc = {**base, "status": "failed", "title": ai_admin.ACTIONS[action][1], "error": e.detail}
        await db.ai_commands.insert_one(dict(doc))
        await audit(ctx, "ai.command_failed", "ai_command", doc["id"], after={"command": body.text, "error": e.detail}, summary=f"IA: '{body.text[:60]}' não pôde ser preparado — {e.detail}")
        return doc
    doc = {**base, **p, "status": "pending_confirmation"}
    await db.ai_commands.insert_one(dict(doc))
    return doc


@router.post("/admin/commands/{command_id}/confirm")
async def confirm(command_id: str, body: ConfirmIn, ctx: dict = Depends(require_perm("ai.admin"))):
    cmd = await db.ai_commands.find_one({"id": command_id, "company_id": ctx["company_id"], "status": "pending_confirmation"}, {"_id": 0})
    if not cmd:
        raise HTTPException(status_code=404, detail="Comando não encontrado ou já processado")
    if cmd["user_id"] != ctx["user"]["user_id"]:
        raise HTTPException(status_code=403, detail="Somente quem emitiu o comando pode confirmá-lo")
    if cmd["critical"] and (body.confirmation or "").strip().lower() != ctx["company"]["name"].strip().lower():
        raise HTTPException(status_code=403, detail="Operação crítica: digite o nome exato da empresa para confirmar")
    fresh = await ai_admin.plan(ctx, cmd["action"], cmd["args"])  # state must not have changed since the preview
    if fresh["before"] != cmd["before"]:
        await db.ai_commands.update_one({"id": command_id}, {"$set": {"status": "stale"}})
        raise HTTPException(status_code=409, detail="O estado do sistema mudou desde a prévia. Envie o comando novamente.")
    claim = await db.ai_commands.update_one({"id": command_id, "status": "pending_confirmation"}, {"$set": {"status": "executing"}})
    if not claim.modified_count:
        raise HTTPException(status_code=409, detail="Comando já está sendo processado")
    try:
        result = await ai_admin.execute(ctx, {**cmd, "target": fresh["target"]})
    except HTTPException as e:
        await db.ai_commands.update_one({"id": command_id}, {"$set": {"status": "failed", "error": e.detail, "executed_at": now_iso()}})
        await audit(ctx, "ai.command_failed", "ai_command", command_id, before=cmd["before"], after={"error": e.detail}, summary=f"IA: falha em '{cmd['title']}' — {e.detail}")
        raise
    target = {**fresh["target"], **({"member_id": result["member_id"]} if "member_id" in result else {})}
    await db.ai_commands.update_one({"id": command_id}, {"$set": {"status": "executed", "result": result, "target": target, "executed_at": now_iso()}})
    await audit(ctx, "ai.command_executed", "ai_command", command_id, before=cmd["before"], after=cmd["after"],
                summary=f"IA executou '{cmd['title']}' a pedido de {cmd['user_name']}: {result['confirmado']}")
    return await db.ai_commands.find_one({"id": command_id}, {"_id": 0})


@router.post("/admin/commands/{command_id}/cancel")
async def cancel(command_id: str, ctx: dict = Depends(require_perm("ai.admin"))):
    res = await db.ai_commands.update_one({"id": command_id, "company_id": ctx["company_id"], "status": "pending_confirmation"}, {"$set": {"status": "cancelled"}})
    if not res.modified_count:
        raise HTTPException(status_code=404, detail="Comando não está pendente")
    return {"ok": True}


@router.post("/admin/commands/{command_id}/undo")
async def undo(command_id: str, ctx: dict = Depends(require_perm("ai.admin"))):
    result = await ai_admin.undo(ctx, command_id)
    return {"ok": True, **result}


_ = get_ctx
