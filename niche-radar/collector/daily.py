"""Broad YouTube discovery. No seed channels, titles or niche keywords."""
import datetime as dt
import json
import os
import time
from pathlib import Path
import collect
import enrich

BASE=Path(__file__).resolve().parents[1]/'data'
DAY=dt.timedelta(days=1)


def inventory(state,report,previous):
    """Build the union of categories returned across all YouTube regions."""
    try:
        regions=sorted({x['snippet']['gl'] for x in collect.yt_get(
            'i18nRegions',{'part':'snippet'},state)['items']})
    except Exception:
        regions=[]
    if not regions:
        regions=previous.get('regions') or ['US']
        report['errors']+=1
    report['regions']=regions
    groups={}
    ok=0
    for region in regions:
        try:
            items=collect.yt_get('videoCategories',dict(part='snippet',regionCode=region,hl='ru'),state)['items']
        except Exception:
            report['errors']+=1
            continue
        ok+=1
        for item in items:
            sn=item['snippet']
            g=groups.setdefault(item['id'],dict(title=sn['title'],regions=[],assignable=False))
            g['regions'].append(region)
            g['assignable'] |= bool(sn.get('assignable'))
    if ok<len(regions):
        for cid,g in previous.get('categories',{}).items():
            if cid not in groups:
                groups[cid]={key:g[key] for key in ('title','regions','assignable')}
    report.update(categories=groups,regionsChecked=ok)
    return groups


def plan(now,groups,previous):
    n=now.date().toordinal()
    def priority(cid):
        last=previous.get('categories',{}).get(cid,{}).get('lastSearch','')
        return (last,not groups[cid]['assignable'],(int(cid)+n)%101)
    # No category restriction: also include videos without a useful category.
    yield dict(part='snippet',type='video',maxResults=50,order='viewCount',
               publishedAfter=(now-7*DAY).isoformat())
    for cid in sorted(groups,key=priority):
        regions=groups[cid]['regions']
        k=n+int(cid)
        yield dict(part='snippet',type='video',maxResults=50,regionCode=regions[k%len(regions)],
                   videoCategoryId=cid,order='viewCount',videoDuration=['medium','long',None][k%3],
                   publishedAfter=(now-DAY*[2,7,30][(k//3)%3]).isoformat())


def discover(now,state,previous,report):
    groups=inventory(state,report,previous)
    ids={}
    def add(items,category):
        for v in items:
            cid=v.get('snippet',{}).get('channelId')
            if cid:ids.setdefault(cid,category)
    exhausted=False
    for params in plan(now,groups,previous):
        cat=params.get('videoCategoryId')
        group=groups.get(cat,{})
        group['lastSearch']=previous.get('categories',{}).get(cat,{}).get('lastSearch','')
        if not exhausted:
            try:
                result=collect.yt_get('search',{k:v for k,v in params.items() if v is not None},
                                      state,cost=100,is_search=True)
                report['searches']+=1
                items=result.get('items',[])
                group.update(lastSearch=now.date().isoformat(),searchVideos=len(items))
                add(items,cat)
            except collect.QuotaExhausted:
                exhausted=True
                report['quotaLimited']=True
                report['errors']+=1
            except Exception:
                report['errors']+=1
        if cat and not group.get('searchVideos'):
            # Independent, cheaper public chart; never count it as a full search.
            try:
                chart=collect.yt_get('videos',dict(part='snippet',chart='mostPopular',
                    regionCode=params['regionCode'],videoCategoryId=cat,maxResults=50),state)
                items=chart.get('items',[])
                group['chartVideos']=len(items)
                add(items,cat)
            except Exception:
                group['chartUnavailable']=True
    report['categoriesWithVideos']=sum(bool(g.get('searchVideos') or g.get('chartVideos')) for g in groups.values())
    report['categoriesSearched']=sum('searchVideos' in g for g in groups.values())
    report['found']=len(ids)
    return ids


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
    ids=discover(now,state,previous,report)
    old={x['id']:x for x in previous.get('rows',[]) if (now-dt.datetime.fromisoformat(x['measured']))<7*DAY}
    for cid in old:ids.setdefault(cid,0)
    catalog=json.loads((BASE/'channels.json').read_text('utf8'))['channels']
    for c in catalog:
        if 3<=(c.get('videos_count') or 0)<=30 and (c.get('first_video_at') or '')>=(now-30*DAY).date().isoformat():
            ids.setdefault(c['id'],0)
    try:
        meta=collect.fetch_channels(list(ids),state)
    except collect.QuotaExhausted:
        report['errors']+=1
        meta={}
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
    print({k:v for k,v in report.items() if k not in ('rows','regions','categories')},'qualified',len(old))

if __name__=='__main__':run()
