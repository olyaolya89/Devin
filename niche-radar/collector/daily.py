"""Broad YouTube discovery. No seed channels, titles or niche keywords."""
import datetime as dt
import json
import os
import time
from pathlib import Path
import collect
import enrich

BASE=Path(__file__).resolve().parents[1]/'data'
CATEGORIES=[1,2,10,15,17,19,20,22,23,24,25,26,27,28,29]
REGIONS=['US','GB','CA','AU','DE','FR','ES','IT','JP','KR','MX','IN','BR']
DAY=dt.timedelta(days=1)

def plan(now):
    n=now.date().toordinal()
    for i,cat in enumerate(CATEGORIES):
        region=REGIONS[(n+i)%len(REGIONS)]
        yield dict(part='snippet',type='video',maxResults=50,regionCode=region,
                   videoCategoryId=cat,order='viewCount',videoDuration=['medium','long'][(n+i)%2],
                   publishedAfter=(now-DAY*[2,7,30][(n+i)%3]).isoformat())

def eligible(videos,subs,total,now):
    if not subs or len({v['id'] for v in videos})!=total or any(not v['duration_sec'] for v in videos):
        return []
    longs=[v for v in videos if v['duration_sec']>180]
    if not 3<=len(longs)<=15:return []
    for v in longs:
        if v['made_for_kids'] or not v['views_available'] or v['views']<max(5000,3*subs):return []
        if not v['published_at'] or not dt.timedelta(0)<=now-dt.datetime.fromisoformat(v['published_at'])<=30*DAY:return []
    return longs

def run():
    now=dt.datetime.now(dt.timezone.utc)
    state=collect._new_state()
    key=os.environ.get('GEMINI_API_KEY')
    path=BASE/'daily.json'
    previous=json.loads(path.read_text('utf-8-sig')) if path.exists() else {}
    ids={}
    report=dict(date=now.isoformat(),searches=0,errors=0,checked=0,rows=[])
    for params in plan(now):
        try:
            videos=collect.yt_get('search',params,state,cost=100,is_search=True)
        except collect.QuotaExhausted:
            report['errors']+=1
            break
        except Exception:
            report['errors']+=1
            continue
        report['searches']+=1
        for v in videos.get('items',[]):
            cid=v['snippet'].get('channelId')
            if cid:ids.setdefault(cid,params['videoCategoryId'])
    report['found']=len(ids)
    old={x['id']:x for x in previous.get('rows',[]) if (now-dt.datetime.fromisoformat(x['measured']))<7*DAY}
    for cid in old:ids.setdefault(cid,0)
    catalog=json.loads((BASE/'channels.json').read_text('utf8'))['channels']
    for c in catalog:
        if 3<=(c.get('videos_count') or 0)<=30 and (c.get('first_video_at') or '')>=(now-30*DAY).date().isoformat():
            ids.setdefault(c['id'],0)
    meta=collect.fetch_channels(list(ids),state)
    gate=enrich.RequestGate(5,time.monotonic()+300)
    reviews=0
    for cid in sorted(ids,key=lambda x:x not in old):
        if cid not in meta:continue
        c=meta[cid]
        st=c['statistics']
        total=int(st.get('videoCount',0))
        subs=int(st.get('subscriberCount',0))
        if not 3<=total<=30 or not subs or st.get('hiddenSubscriberCount'):
            old.pop(cid,None)
            continue
        if int(st.get('viewCount',0))<3*max(5000,3*subs):
            old.pop(cid,None)
            continue
        try:
            videos=collect.fetch_videos(c,state)
        except collect.QuotaExhausted:
            report['errors']+=1
            break
        except Exception:
            report['errors']+=1
            continue
        report['checked']+=1
        longs=eligible(videos,subs,total,now)
        prior=old.pop(cid,None)
        if not longs:continue
        sn=c['snippet']
        row=dict(id=cid,title=sn['title'],country=sn.get('country'),handle=sn.get('customUrl'),
                 language=(sn.get('defaultLanguage') or longs[0].get('audio_language') or '').split('-')[0],
                 subs=subs,first=min(v['published_at'] for v in longs),known=True,measured=now.isoformat(),
                 videos=[[v['id'],v['title_original'] or v['title'],v['views'],v['published_at'],v['duration_sec']] for v in longs])
        if prior and {v[0] for v in prior['videos']}=={v[0] for v in row['videos']} and now-dt.datetime.fromisoformat(prior['checked'])<7*DAY:
            old[cid]={**prior,**row}
            continue
        if not key or reviews>=10:
            report['errors']+=1
            continue
        reviews+=1
        ch={**row,'videos':longs,'description':sn.get('description','')}
        if not enrich.enrich(ch,key,now,gate=gate):
            report['errors']+=1
            continue
        if ch.get('notes_source')=='gemini+video' and ch.get('is_faceless') is True:
            old[cid]={**row,'checked':now.isoformat(),'faceless':True,'source':'daily',
                      'label':ch.get('subniche_ru') or ch.get('niche_ru') or row['title'],
                      'format':ch.get('production_style')}
    report['rows']=list(old.values())
    report['reviews']=reviews
    path.write_text(json.dumps(report,ensure_ascii=False),encoding='utf8')
    print({k:v for k,v in report.items() if k!='rows'},'qualified',len(old))

if __name__=='__main__':run()
