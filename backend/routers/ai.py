"""AI endpoints: management assistant (streaming, real data only) and AI administrator
(parse -> plan -> confirm -> execute -> undo, fully audited)."""

import json
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from lib import ai, ai_admin, ai_ops
from lib.dates import today_iso
from lib.catalog import COMM_MODES
from lib.audit import audit
from lib.db import db
from lib.tenancy import get_ctx, require_perm
from lib.util import new_id, now_iso

router = APIRouter(prefix="/ai")


class AskIn(BaseModel):
    text: str = Field(min_length=2, max_length=1000)


class AssistantAskIn(AskIn):
    # How the user asked. "voice" = transcribed from a recorded message (the transcript is what is answered).
    input_mode: Literal["text", "voice"] = "text"


class TranscriptOut(BaseModel):
    text: str


AUDIO_TYPES = {"audio/webm": "webm", "audio/ogg": "webm", "audio/mp4": "mp4", "audio/m4a": "m4a", "audio/x-m4a": "m4a",
               "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "video/webm": "webm", "video/mp4": "mp4"}
MAX_AUDIO_BYTES = 10 * 1024 * 1024  # ~10 min of compressed speech; recorder stops at 2 min


def _need_assistant_finance(ctx: dict) -> None:
    if "finance.view" not in ctx["perms"]:
        raise HTTPException(status_code=403, detail="O assistente gerencial exige permissão de ver o financeiro")


class ConfirmIn(BaseModel):
    confirmation: str | None = Field(default=None, max_length=200)


@router.get("/assistant/history")
async def assistant_history(ctx: dict = Depends(require_perm("ai.assistant"))):
    return await ai.history(ctx, "assistant", 40)


@router.post("/assistant/transcribe", response_model=TranscriptOut)
async def transcribe(audio: UploadFile = File(...), ctx: dict = Depends(require_perm("ai.assistant"))):
    """Voice message -> text. Only transcribes; the client then sends the transcript to /assistant/ask."""
    _need_assistant_finance(ctx)
    ctype = (audio.content_type or "").split(";")[0].strip().lower()
    ext = AUDIO_TYPES.get(ctype)
    if not ext:
        raise HTTPException(status_code=415, detail="Formato de áudio não suportado")
    data = await audio.read(MAX_AUDIO_BYTES + 1)
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="Áudio muito longo. Grave mensagens de até 2 minutos.")
    if len(data) < 1000:
        raise HTTPException(status_code=422, detail="Áudio vazio ou curto demais")
    await ai.consume_quota(ctx, "transcribe")
    text = await ai.transcribe(data, f"voz.{ext}")
    if len(text) < 2:
        raise HTTPException(status_code=422, detail="Não entendi o áudio. Tente falar mais perto do microfone.")
    return {"text": text[:1000]}


@router.post("/assistant/ask")
async def ask(body: AssistantAskIn, ctx: dict = Depends(require_perm("ai.assistant"))):
    _need_assistant_finance(ctx)
    await ai.consume_quota(ctx, "assistant")
    past = await ai.history(ctx, "assistant", 8)
    data = await ai.snapshot(ctx)
    system = ai.ASSISTANT_SYSTEM.format(empresa=ctx["company"]["name"], dados=json.dumps(data, ensure_ascii=False, default=str))
    convo = "\n".join(f"{'Usuário' if m['role'] == 'user' else 'Assistente'}: {m['content']}" for m in past)
    prompt = (f"Conversa anterior:\n{convo}\n\n" if convo else "") + f"Pergunta: {body.text}"
    await ai.save_message(ctx, "assistant", "user", body.text, {"input_mode": body.input_mode})

    async def gen():
        parts: list[str] = []
        try:
            async for chunk in ai.stream(system, f"assist-{ctx['company_id']}-{new_id()}", prompt):
                parts.append(chunk)
                yield f"data: {json.dumps({'delta': chunk})}\n\n"
        except Exception:
            yield f"data: {json.dumps({'error': 'Falha ao consultar a IA. Tente novamente.'})}\n\n"
        if parts:  # output_mode is ready for future spoken replies ("voice"); today always text
            await ai.save_message(ctx, "assistant", "assistant", "".join(parts), {"output_mode": "text"})
        yield "data: {\"done\": true}\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@router.get("/admin/commands")
async def commands(ctx: dict = Depends(require_perm("ai.admin"))):
    return await db.ai_commands.find({"company_id": ctx["company_id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)


@router.post("/admin/command")
async def command(body: AskIn, ctx: dict = Depends(require_perm("ai.admin"))):
    """Staff-only, authenticated. Client messages never reach this endpoint."""
    await ai.consume_quota(ctx, "admin")
    from datetime import date as _d
    today = today_iso()
    weekday = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"][_d.fromisoformat(today).weekday()]
    raw = await ai.complete(ai_admin.PARSER_SYSTEM, f"admin-{ctx['company_id']}-{new_id()}", f"Hoje é {today} ({weekday}-feira).\nPedido do usuário: {body.text}")
    intent = ai.parse_json(raw)
    action, args, reply = intent.get("action"), intent.get("args"), intent.get("reply")
    action = action if isinstance(action, str) else "reject"
    args = args if isinstance(args, dict) else {}
    reply = reply if isinstance(reply, str) else ""
    base = {"id": new_id(), "company_id": ctx["company_id"], "user_id": ctx["user"]["user_id"],
            "user_name": ctx["user"].get("name") or ctx["user"].get("email"), "command": body.text,
            "action": action, "args": args, "reply": reply, "created_at": now_iso()}
    if action in ai_ops.READS:  # read-only: answered now from real data, nothing changes
        perm, title = ai_ops.READS[action]
        try:
            if perm not in ctx["perms"]:
                raise HTTPException(status_code=403, detail=f"Você não tem permissão para: {title}")
            doc = {**base, "status": "answered", "title": title, "result": await ai_ops.answer(ctx, action, args)}
        except HTTPException as e:
            doc = {**base, "status": "failed", "title": title, "error": e.detail}
        await db.ai_commands.insert_one(dict(doc))
        return doc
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
    target = {**fresh["target"], **result.pop("target_extra", {}), **({"member_id": result["member_id"]} if "member_id" in result else {})}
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


# ---- Daily summary ("Resumo diário IA") -------------------------------------------------
DAILY_SYSTEM = """Você escreve o resumo matinal da empresa "{empresa}" para o dono, em português do Brasil.
Use SOMENTE os dados JSON abaixo. Estrutura curta: 1) Ontem (vendas e recebimentos), 2) Vence hoje,
3) Quem cobrar (priorize maior valor em atraso; respeite: clientes com comunicação "Não enviar mensagens" NÃO devem ser contatados — diga isso),
4) Uma sugestão prática. Valores em R$ 1.234,56. Se não houver dados, diga isso. Não invente nada. DADOS:
{dados}"""


async def _daily_data(company: dict) -> dict:
    from datetime import date as _date, timedelta as _td
    from lib.dates import today_iso as _today
    cid, today = company["id"], _today()
    yday = (_date.fromisoformat(today) - _td(days=1)).isoformat()
    ys = await db.sales.find({"company_id": cid, "status": {"$ne": "cancelled"}, "date": yday}, {"_id": 0, "total": 1, "client_name": 1}).to_list(5000)
    yp = await db.payments.find({"company_id": cid, "status": "confirmed", "paid_at": yday}, {"_id": 0, "amount": 1}).to_list(5000)
    due = await db.sales.aggregate([
        {"$match": {"company_id": cid, "status": {"$in": ["open", "partial"]}}}, {"$unwind": "$installments"},
        {"$match": {"installments.remaining": {"$gt": 0.005}, "installments.due_date": {"$lte": today}}},
        {"$group": {"_id": "$client_id", "cliente": {"$first": "$client_name"}, "vence_hoje": {"$sum": {"$cond": [{"$eq": ["$installments.due_date", today]}, "$installments.remaining", 0]}},
                    "em_atraso": {"$sum": {"$cond": [{"$lt": ["$installments.due_date", today]}, "$installments.remaining", 0]}}}},
        {"$sort": {"em_atraso": -1}}, {"$limit": 10},
    ]).to_list(10)
    modes = {c["id"]: c.get("comm_mode") for c in await db.clients.find({"company_id": cid, "id": {"$in": [d["_id"] for d in due]}}, {"_id": 0, "id": 1, "comm_mode": 1}).to_list(10)}
    queue = await db.collection_messages.count_documents({"company_id": cid, "status": "queued_manual"})
    return {"hoje": today, "ontem": {"data": yday, "vendas": len(ys), "faturamento": round(sum(s["total"] for s in ys), 2),
                                     "recebido": round(sum(p["amount"] for p in yp), 2)},
            "clientes_para_cobrar": [{"cliente": d["cliente"], "vence_hoje": round(d["vence_hoje"], 2), "em_atraso": round(d["em_atraso"], 2),
                                      "comunicacao": COMM_MODES.get(modes.get(d["_id"]) or "manual")} for d in due],
            "mensagens_na_fila_de_cobranca": queue,
            "bloqueio_geral_ativo": bool((company.get("settings") or {}).get("messaging_block"))}


async def generate_daily(company: dict, source: str) -> dict:
    from lib.dates import today_iso as _today
    data = await _daily_data(company)
    text = await ai.complete(DAILY_SYSTEM.format(empresa=company["name"], dados=json.dumps(data, ensure_ascii=False)), f"daily-{company['id']}-{new_id()}", "Escreva o resumo de hoje.")
    doc = {"company_id": company["id"], "date": _today(), "text": text, "data": data, "source": source, "generated_at": now_iso()}
    await db.daily_summaries.update_one({"company_id": company["id"], "date": doc["date"]}, {"$set": doc}, upsert=True)
    return doc


def _need_finance(ctx: dict) -> None:
    if "finance.view" not in ctx["perms"]:  # the summary lists debtors and money figures
        raise HTTPException(status_code=403, detail="Sem permissão para ver dados financeiros")


@router.get("/daily-summary")
async def daily_summary(ctx: dict = Depends(require_perm("ai.assistant"))):
    from lib.dates import today_iso as _today
    _need_finance(ctx)
    return await db.daily_summaries.find_one({"company_id": ctx["company_id"], "date": _today()}, {"_id": 0})


@router.post("/daily-summary/generate")
async def daily_generate(ctx: dict = Depends(require_perm("ai.assistant"))):
    _need_finance(ctx)
    await ai.consume_quota(ctx, "daily")
    return {k: v for k, v in (await generate_daily(ctx["company"], "manual")).items() if k != "_id"}


async def daily_all() -> None:
    from lib.dates import today_iso as _today
    month = _today()[:7]
    for company in await db.companies.find({"status": "active", "modules.ai": True}, {"_id": 0}).to_list(10000):
        if await db.daily_summaries.find_one({"company_id": company["id"], "date": _today()}):
            continue  # idempotent per company/day
        plan = await db.plans.find_one({"id": (company.get("subscription") or {}).get("plan_id")}, {"_id": 0}) or {}
        used = await db.ai_usage.count_documents({"company_id": company["id"], "month": month})
        if used >= (plan.get("limits") or {}).get("ai_requests_month", 0):
            continue
        try:
            await generate_daily(company, "cron")
            await db.ai_usage.insert_one({"id": new_id(), "company_id": company["id"], "user_id": None, "kind": "daily", "month": month, "created_at": now_iso()})
        except Exception:  # one failing company never blocks the others
            continue
