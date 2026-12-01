import argparse
from shared import main
p=argparse.ArgumentParser(); p.add_argument('--input'); p.add_argument('--route',required=True); p.add_argument('--shard',required=True); a=p.parse_args()
main('membership',a.route,a.input,a.shard,'/api/team/invite',['email','role'],['email','role'],['email'])