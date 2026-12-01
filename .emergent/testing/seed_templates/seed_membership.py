import argparse
from pathlib import Path
HERE=Path("/app/.emergent/testing/seed_templates")
from shared import main
p=argparse.ArgumentParser(); p.add_argument('--input'); p.add_argument('--route',required=True); p.add_argument('--shard',required=True); a=p.parse_args()
main('membership',a.route,a.input,a.shard,'/api/team/invite',['email','role'],['email','role'],['email'])