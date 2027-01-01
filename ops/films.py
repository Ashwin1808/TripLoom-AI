"""Refresh the offline CC0 film snapshot. Never import user data or poster artwork."""
import argparse
import json
from pathlib import Path
import time
from urllib.request import Request, urlopen

# Festival programming choices. Audio and genre describe the programmed edition.
program = """Q60424165 Telugu Action
Q13417189 English Sci-Fi
Q229633 Hindi Comedy
Q155653 Japanese Fantasy
Q13423399 Hindi Romance
Q109228991 English Sci-Fi
Q21697406 Japanese Romance
Q114322727 Kannada Thriller
Q20856802 English Musical
Q25188 English Sci-Fi
Q13897247 Telugu Action
Q196602 Japanese Fantasy
Q3521099 English Comedy
Q15401703 Malayalam Thriller
Q843949 Hindi Drama
Q102147287 Tamil Action"""

def records(cache):
    for line in program.splitlines():
        qid, language, genre = line.split()
        if cache:
            item = json.loads((cache/(qid+'.json')).read_text())
        else:
            req = Request(f'https://www.wikidata.org/wiki/Special:EntityData/{qid}.json',
                          headers={'User-Agent':'TriploomLab/1.0 (https://github.com/Ashwin1808/TripLoom-AI)'})
            time.sleep(1)
            with urlopen(req,timeout=30) as response:
                item = json.load(response)['entities'][qid]
        title = (item['labels'].get('en') or item['labels']['mul'])['value']
        years = [int(v['mainsnak']['datavalue']['value']['time'][1:5])
                 for v in item['claims']['P577'] if 'datavalue' in v['mainsnak'] and v['rank']!='deprecated']
        year = min(years)
        minutes = next(int(x['amount']) for v in item['claims']['P2047'] if v['rank']!='deprecated' and (x:=v['mainsnak'].get('datavalue',{}).get('value',{})).get('unit','').endswith('/Q7727'))
        if item['id']!=qid or not 1880<=year<=2100 or not 1<=len(title)<=90:
            raise ValueError('Unexpected Wikidata record '+qid)
        yield dict(qid=qid,title=title,year=year,minutes=minutes,language=language,genre=genre)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,help='Optional local folder of Wikidata entity objects')
    data=list(records(parser.parse_args().cache))
    output=Path(__file__).resolve().parents[1]/'web/films.json'
    temp=output.with_suffix('.json.new')
    temp.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
    temp.replace(output)
    print('Wrote', len(data), 'Wikidata films. Review git diff before rebuilding web.')
