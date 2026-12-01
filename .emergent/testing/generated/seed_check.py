from pathlib import Path
import json,sys,requests,subprocess,os,argparse
HERE=Path("/app/.emergent/testing/generated")
BASE=os.environ.get('NEXORA_PUBLIC_URL','https://nexora-ai-223--1o8xy0t0.preview.emergentagent.com').rstrip('/')
def check(token, company=None, role=None):
 h={'Authorization':f'Bearer {token}'}
 r=requests.get(BASE+'/api/me',headers=h,timeout=20)
 if r.status_code!=200: return {'ok':False,'status':r.status_code,'reason':'current Clerk principal is not readable'}
 c=requests.get(BASE+'/api/context',headers=h,timeout=20)
 if c.status_code!=200: return {'ok':False,'status':c.status_code,'reason':'principal has no active company; selectively reseed onboarding fixture'}
 body=c.json(); user=r.json().get('user',r.json()); companies=user.get('companies') or []; active=next((x for x in companies if x.get('id')==body.get('company_id')),companies[0] if companies else {}); actual=(body.get('role') or active.get('role')); result={'ok':True,'user':r.json(),'company':body.get('company',active),'role':actual,'requested_company':company}
 if company and result['company'].get('id') != company and result['company'].get('name') != company: result.update(ok=False,reason='requested company is not the active company')
 if role and actual != role: result.update(ok=False,reason=f'current role is {actual!r}, required {role!r}')
 return result
if __name__=='__main__':
 try:
  ap=argparse.ArgumentParser(); ap.add_argument('token',nargs='?'); ap.add_argument('--company'); ap.add_argument('--role'); a=ap.parse_args()
  token=a.token or subprocess.check_output([sys.executable,'/app/backend/tests/clerk_helper.py','token',os.environ.get('NEXORA_SEED_EMAIL','owner+clerk_test@example.com')],text=True).strip().splitlines()[-1]
  result=check(token,a.company,a.role); print(json.dumps(result,ensure_ascii=False)); raise SystemExit(0 if result.get('ok') else 1)
 except Exception as e: print(json.dumps({'ok':False,'error':repr(e)})); raise