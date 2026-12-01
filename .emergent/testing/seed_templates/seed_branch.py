import argparse
from shared import main
p=argparse.ArgumentParser(); p.add_argument('--input'); p.add_argument('--route',required=True); p.add_argument('--shard',required=True); p.add_argument('--count',type=int,default=1); a=p.parse_args()
main('branch',a.route,a.input,a.shard,'/api/branches',['name'],['name'],['name'])