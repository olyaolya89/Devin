import json, os, re, urllib.request, urllib.parse, datetime
from pathlib import Path
BASE = Path(__file__).resolve().parents[1]
def main():
 source=json.loads((BASE/'data/tube-sources.json').read_text())
 catalogue={c['id']:c for c in json.loads((BASE/'data/channels.json').read_text('utf8'))['channels']}
 keys=[k.strip() for k in os.environ.get('YOUTUBE_API_KEY','').split(',') if k.strip()]
 key_index=0
 def api(resource, **params):
  nonlocal key_index
  while key_index<len(keys):
   url='https://www.googleapis.com/youtube/v3/'+resource+'?'+urllib.parse.urlencode(params)
   try:
    with urllib.request.urlopen(urllib.request.Request(url,headers={'x-goog-api-key':keys[key_index]}),timeout=30) as r: return json.load(r).get('items',[])
   except urllib.error.HTTPError as e:
    if e.code in (403,429): key_index+=1
    else: raise RuntimeError('YouTube request failed')
  raise RuntimeError('YouTube quota unavailable')
 def duration(s):
  m=re.fullmatch(r'PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?',s)
  return sum(int(x or 0)*w for x,w in zip(m.groups(),[3600,60,1])) if m else 0
 out=[]; failures=[]
 now=datetime.datetime.now(datetime.timezone.utc).isoformat()
 watch=BASE/'data/month.json'
 tracked=json.loads(watch.read_text('utf8')) if watch.exists() else []
 tracked_ids={r['id']:r for r in tracked}
 for channel_id in dict.fromkeys(list(tracked_ids)+source['ids']):
 for channel_id in source['ids']:
  old=catalogue.get(channel_id,{})
  row={k:old.get(k) for k in ['id','title','subs','country','language','first_video_at','niche','niche_ru','subniche_ru','is_monetized','rpm','rpm_source','uses_ai_mode','notes_source']}
  row['id']=channel_id
  row['style']=(old.get('production_styles') or [old.get('production_style')])[0]
  row['videos']=old.get('videos',[])
  row['updated_at']=old.get('updated_at')
  if keys:
   try:
    c=api('channels',part='snippet,statistics,contentDetails',id=channel_id)[0]
    sn=c['snippet'];st=c['statistics']
    ids=api('playlistItems',part='contentDetails',playlistId=c['contentDetails']['relatedPlaylists']['uploads'],maxResults=50)
    videos=api('videos',part='snippet,statistics,contentDetails,status',id=','.join(x['contentDetails']['videoId'] for x in ids)) if ids else []
    row.update(title=sn['title'],country=sn.get('country'),subs=None if st.get('hiddenSubscriberCount') else int(st.get('subscriberCount',0)),total_videos=int(st.get('videoCount',0)),updated_at=now)
    row['videos']=[dict(id=v['id'],title=v['snippet']['title'],views=int(v.get('statistics',{}).get('viewCount',0)),published_at=v['snippet']['publishedAt'],duration_sec=duration(v['contentDetails']['duration']),thumbnail=v['snippet'].get('thumbnails',{}).get('high',{}).get('url'),language=v['snippet'].get('defaultAudioLanguage',v['snippet'].get('defaultLanguage')),kids=v.get('status',{}).get('madeForKids',False)) for v in videos]
    if not row.get('language'):
     langs=[v['language'].split('-')[0] for v in row['videos'] if v.get('language')]
     row['language']=max(set(langs),key=langs.count) if langs else None
    if row['total_videos']<=len(videos) and videos: row['first_video_at']=min(v['published_at'] for v in row['videos'])
   except Exception:
    failures.append(channel_id)
  if channel_id in tracked_ids and keys and channel_id not in failures and row.get('title'):
   item=tracked_ids[channel_id]
   full=row['total_videos']==len({v['id'] for v in row['videos']}) and all(v['duration_sec']>0 and not v['kids'] for v in row['videos'])
   longs=[[v['id'],v['title'],v['views'],v['published_at'],v['duration_sec']] for v in row['videos'] if v['duration_sec']>180]
   item.update(title=row['title'],subs=row['subs'],measured=now,known=full,videos=longs,
               first=min((v[3] for v in longs),default=None))
  if channel_id in source['ids'] and row.get('title'): out.append(row)
 if tracked and keys: watch.write_text(json.dumps(tracked,ensure_ascii=False),encoding='utf8')
 failures=[i for i in failures if i in source['ids']]
 (BASE/'data/tube.json').write_text(json.dumps(dict(generated_at=now,source=source,channels=out,failures=failures,missing=[i for i in source['ids'] if i not in {r['id'] for r in out}]),ensure_ascii=False),encoding='utf8')
 print('Tube channels',len(out),'videos',sum(len(r['videos']) for r in out),'failures',len(failures))
if __name__=='__main__': main()
