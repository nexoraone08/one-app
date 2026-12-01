from pathlib import Path
import json,sys,requests,subprocess,os
HERE=Path("/app/.emergent/testing/generated")
BASE=os.environ.get('NEXORA_PUBLIC_URL','https://nexora-ai-223--1o8xy0t0.preview.emergentagent.com').rstrip('/')
def check(token, company=None):
 h={'Authorization':f'Bearer {token}'}
 r=requests.get(BASE+'/api/me',headers=h,timeout=20)
 if r.status_code!=200: return {'ok':False,'status':r.status_code,'reason':'current Clerk principal is not readable'}
 c=requests.get(BASE+'/api/context',headers=h,timeout=20)
 if c.status_code!=200: return {'ok':False,'status':c.status_code,'reason':'principal has no active company; selectively reseed onboarding fixture'}
 body=c.json(); user=r.json().get('user',r.json()); companies=user.get('companies') or []; active=next((x for x in companies if x.get('id')==body.get('company_id')),companies[0] if companies else {}); return {'ok':True,'user':r.json(),'company':body.get('company',active),'role':(body.get('member') or {}).get('role') or active.get('role'),'requested_company':company}
if __name__=='__main__':
 try:
  token=sys.argv[1] if len(sys.argv)>1 else subprocess.check_output([sys.executable,'/app/backend/tests/clerk_helper.py','token',os.environ.get('NEXORA_SEED_EMAIL','owner+clerk_test@example.com')],text=True).strip().splitlines()[-1]
  print(json.dumps(check(token),ensure_ascii=False)); raise SystemExit(0)
 except Exception as e: print(json.dumps({'ok':False,'error':repr(e)})); raise