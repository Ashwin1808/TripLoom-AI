"""Create one GitOps release from the three verified publisher artifacts."""
import json
import re
import sys
from pathlib import Path

def release(source,registry,sha):
    if not re.fullmatch(r'[0-9]{12}\.dkr\.ecr\.[a-z0-9-]+\.amazonaws\.com',registry):
        raise ValueError('Expected the private ECR hostname, without a slash')
    if not re.fullmatch('[a-f0-9]{40}',sha):
        raise ValueError('Expected a commit SHA')
    digests={}
    for name in ('web','planner','catalog'):
        image=(source/(name+'.txt')).read_text().strip()
        prefix=registry+'/triploom-'+name+'@'
        if not image.startswith(prefix) or not re.fullmatch('sha256:[a-f0-9]{64}',image[len(prefix):]):
            raise ValueError('Invalid verified image for '+name)
        digests[name]=image[len(prefix):]
    return dict(registry=registry+'/',sourceRevision=sha,digests=digests)

if __name__=='__main__':
    _,source,registry,sha,destination=sys.argv
    data=release(Path(source),registry,sha)
    Path(destination).write_text(json.dumps(data,indent=2)+'\n')
