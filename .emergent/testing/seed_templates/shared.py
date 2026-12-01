from pathlib import Path
HERE = Path("/app/.emergent/testing/seed_templates")
import hashlib, json, os, subprocess, sys, traceback, uuid
import requests

BASE = os.environ.get("NEXORA_PUBLIC_URL", "https://nexora-ai-223--1o8xy0t0.preview.emergentagent.com").rstrip("/")
EMAIL = os.environ.get("NEXORA_SEED_EMAIL", "owner+clerk_test@example.com")

def token():
    p = subprocess.run([sys.executable, "/app/backend/tests/clerk_helper.py", "token", EMAIL], text=True, capture_output=True, check=True)
    return p.stdout.strip().splitlines()[-1]

def ns(shard, field, value, ordinal=0):
    if not isinstance(value, str) or value.startswith(shard + "-"): return value
    tok = uuid.uuid5(uuid.NAMESPACE_DNS, f"{shard}:{field}:{value}:{ordinal}").hex[:8]
    if "@" in value: return f"{shard}-{tok}-{value.split('@',1)[0]}@{value.split('@',1)[1]}"
    return f"{shard}-{tok}-{value}"

def run(entity, route, rows, shard, endpoint, required, nonempty, namespaced, identity):
    for r in rows:
        missing=[k for k in required if k not in r]; empty=[k for k in nonempty if not r.get(k)]
        if missing or empty: raise ValueError(f"{entity}: required={missing!r} non_empty={empty!r}")
    if route != "api": raise RuntimeError(f"{entity!r} supports only route 'api'; db route has no safe ORM contract")
    out=[]; created=0; existing=0; headers={"Authorization": f"Bearer {token()}"}
    listed=[]
    get=requests.get(BASE+endpoint,headers=headers,timeout=30)
    if get.status_code==200 and isinstance(get.json(),list): listed=get.json()
    for i, original in enumerate(rows):
        r=dict(original)
        for f in namespaced:
            if f in r: r[f]=ns(shard,f,r[f],i)
        wanted={f:r.get(f) for f in (identity or namespaced or []) if f in r}
        # Identity matching is scoped to the owner whenever the API returns it.
        doc=next((x for x in listed if all(x.get(k)==v for k,v in wanted.items())),None) if wanted else None
        if doc is None:
            resp=requests.post(BASE+endpoint, json=r, headers=headers, timeout=30)
            if resp.status_code not in (200,201): raise RuntimeError(f"{entity!r} api status={resp.status_code!r} body={resp.text[:500]!r}")
            doc=resp.json(); created+=1
        else: existing+=1
        doc=dict(doc); doc["id"]=str(doc.get("id") or doc.get("_id") or "")
        if not doc["id"]: raise RuntimeError(f"{entity!r} returned empty id")
        out.append(doc)
    after=requests.get(BASE+endpoint,headers=headers,timeout=30)
    if after.status_code==200 and isinstance(after.json(),list):
        fresh=after.json(); checked=[]
        for x in out:
            match=next((y for y in fresh if y.get('id')==x.get('id')),None)
            if match is None:
                raise RuntimeError(f"{entity!r} readback did not contain id={x.get('id')!r}")
            checked.append(match)
        out=checked
    if len(out) < len(rows):
        raise RuntimeError(f"{entity!r} read_back={len(out)!r} requested={len(rows)!r}")
    result={"entity":entity,"requested":len(rows),"created":created,"existing":existing,"read_back":len(out),"ids":[x["id"] for x in out],"records":out,"route":route,"shard":shard}
    print(f"CONFIRMED: {entity} requested={len(rows)} created={created} existing={existing} read_back={len(out)} (namespace {shard})")
    print(json.dumps(result,ensure_ascii=False))
    return result

def main(entity, route, input_path, shard, endpoint, required, nonempty, namespaced):
    try:
        rows=json.load(open(input_path)) if input_path else json.load(sys.stdin)
        if not isinstance(rows,list): raise ValueError("input must be a JSON array")
        count = int(os.environ.get("SEED_COUNT", "1"))
        if count < 1: raise ValueError(f"count={count!r} must be positive")
        if count > 1:
            if len(rows) != 1: raise ValueError("--count requires exactly one input record")
            rows = [dict(rows[0]) for _ in range(count)]
        return run(entity,route,rows,shard,endpoint,required,nonempty,namespaced,[])
    except Exception as e:
        err=traceback.format_exc(); print(json.dumps({"entity":entity,"requested":0,"created":0,"existing":0,"read_back":0,"ids":[],"records":[],"route":route,"shard":shard,"error":err}))
        print(f"{e!r}", file=sys.stderr); raise