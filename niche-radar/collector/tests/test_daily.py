import datetime as dt
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import daily

class DailyTests(unittest.TestCase):
    def test_dynamic_categories(self):
        def api(name, params, state, **kwargs):
            if name=='i18nRegions':
                return {'items':[{'snippet':{'gl':r}} for r in ['FR','JP']]}
            if name=='videoCategories':
                return {'items':[{'id':i,'snippet':{'title':i,'assignable':i!='99'}}
                          for i in (['1','99'] if params['regionCode']=='FR' else ['1','77'])]}
            if name=='search' and params.get('videoCategoryId')=='99':
                raise daily.collect.QuotaExhausted()
            return {'items':[{'snippet':{'channelId':params.get('videoCategoryId','any')}}]}
        report=dict(errors=0,searches=0)
        now=dt.datetime.now(dt.timezone.utc)
        with patch.object(daily.collect,'yt_get',api):
            ids=daily.discover(now,{}, {},report)
        self.assertEqual(set(ids),{'1','77','99','any'})
        self.assertEqual(report['categoriesSearched'],2)
        self.assertEqual(report['categoriesWithVideos'],3)
        self.assertEqual(list(daily.plan(now,report['categories'],report))[1]['videoCategoryId'],'99')
    def test_floor(self):
        now=dt.datetime.now(dt.timezone.utc)
        vs=[dict(id=str(i),duration_sec=350,views=6000,views_available=True,
                 made_for_kids=False,published_at=now.isoformat()) for i in range(3)]
        self.assertTrue(daily.eligible(vs,2000,3,now))
        vs[0]['views']=5999
        self.assertFalse(daily.eligible(vs,2000,3,now))

