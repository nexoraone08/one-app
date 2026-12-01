import argparse, json
from pathlib import Path
HERE=Path("/app/.emergent/testing/seed_templates")
p=argparse.ArgumentParser(); p.add_argument('--input'); p.add_argument('--route',required=True); p.add_argument('--shard',required=True); a=p.parse_args()
raise SystemExit("user records are owned by Clerk; seed through clerk test tickets, not an application write path")