import unittest
from fixtures import response

class SyntheticData(unittest.TestCase):
    def test_incidents(self):
        rows=response('/api/now/table/incident',dict(sysparm_display_value='all'))['result']
        self.assertEqual(len(rows),6)
        self.assertEqual(rows[0]['number']['value'],'INC1001042')
        self.assertEqual(rows[0]['u_offender']['value'],'payments')
    def test_jobs(self):
        data=response('/api/v2/metrics/query',dict(metricSelector='count:splitBy("status")'))['result'][0]['data']
        self.assertEqual({r['dimensionMap']['status']:r['values'][0] for r in data},{'successful':6,'failed':1})
    def test_no_live_route(self):
        self.assertIsNone(response('/api/v2/job_templates/7/launch',{}))
if __name__=='__main__':unittest.main()
