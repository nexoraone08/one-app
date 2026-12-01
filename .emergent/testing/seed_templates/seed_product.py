import argparse
from pathlib import Path
HERE=Path("/app/.emergent/testing/seed_templates")
from shared import main
p=argparse.ArgumentParser(); p.add_argument('--input'); p.add_argument('--route',required=True); p.add_argument('--shard',required=True); p.add_argument('--count',type=int,default=1); a=p.parse_args()
import os; os.environ['SEED_COUNT']=str(a.count)
main('product',a.route,a.input,a.shard,'/api/products',['name','price'],['name'],['name','code'])