import copy, sys, unittest
from pathlib import Path
from qa_gate import layout, read_json, sync

class Gate(unittest.TestCase):
    def test_geometry(self):
        rows=copy.deepcopy(self.rows)
        rows[1]['bounds'][0][3]=851
        with self.assertRaisesRegex(ValueError,'Unsafe'):
            layout(rows,self.data)

    def test_offset(self):
        cues=copy.deepcopy(self.cues)
        cues[1]['sample']+=1
        with self.assertRaisesRegex(ValueError,'Sample offset'):
            sync(cues,self.data)

    def test_missing(self):
        with self.assertRaisesRegex(ValueError,'Missing SFX'):
            sync(self.cues[:-1],self.data)

if __name__=='__main__':
    out=Path(sys.argv.pop(1))
    Gate.rows=read_json(out/'demo-short-1080x1920.layout.json')
    Gate.data=read_json(out/'word_timestamps.json')
    Gate.cues=read_json(out/'cues.json')
    unittest.main()
