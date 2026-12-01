import argparse,json,subprocess,sys,time,traceback
from pathlib import Path
HERE=Path("/app/.emergent/testing/tests/shard_a/tests/seed/templates")
def main():
 p=argparse.ArgumentParser(); p.add_argument('--shard',required=True); p.add_argument('--plan',required=True); p.add_argument('--output-dir',required=True); a=p.parse_args(); out=Path(a.output_dir); out.mkdir(parents=True,exist_ok=True)
 plan=json.load(open(a.plan)); manifest=json.load(open(HERE/'MANIFEST.json')); order={e['entity']:i for i,e in enumerate(manifest['entities'])}; plan=sorted(plan,key=lambda x:order.get(x['entity'],999)); ids={}; results=[]; lines=[]; ok=True
 for ent in plan:
  entity=ent['entity']; rows=ent.get('records') or ([ent['record']]*ent.get('count',1) if 'record' in ent else []); clean=[]
  for r in rows:
   r=dict(r); r.pop('alias',None); clean.append(r)
  cmd=[sys.executable,str(HERE/f"seed_{entity}.py"),'--shard',a.shard,'--route',ent.get('route','api')]
  t=time.time()
  try:
   cp=subprocess.run(cmd,input=json.dumps(clean),text=True,capture_output=True,timeout=180); lines += cp.stdout.splitlines();
   obj=json.loads(cp.stdout.splitlines()[-1]); results.append(obj); ok &= cp.returncode==0 and obj.get('read_back',0)>=len(rows)
   if cp.returncode: ok=False; obj.setdefault('error',cp.stderr)
  except Exception:
   obj={'entity':entity,'requested':len(rows),'error':traceback.format_exc()}; results.append(obj); ok=False
  print(f"TIMING {entity} records={len(rows)} seconds={time.time()-t:.3f}")
  for i,r in enumerate(obj.get('records',[])):
   alias=(rows[i].get('alias') if i<len(rows) else None) or (f"{entity}-{i+1}"); ids[alias]=r
 open(out/'ids.json','w').write(json.dumps(ids,ensure_ascii=False,indent=2)); open(out/'seed_output.txt','w').write('\n'.join(lines)+'\n')
 final={'shard':a.shard,'entities':results,'ok':ok}; print(json.dumps(final,ensure_ascii=False)); return 0 if ok else 1
if __name__=='__main__': sys.exit(main())