"""Evidence associations only. Does not assert individual release acceptance."""
import json
from pathlib import Path
p=Path('docs/capabilities.json');rows=json.loads(p.read_text())
links={
'TITAN-0003':('A05','ml/test_engine.py','python-tests.log','Reject a normalized case/whitespace duplicate copied from training into holdout; fixture split fingerprints distinct.'),
'TITAN-0009':('B03','tests/v2.test.mjs','node-tests.log','Create v1 and v2 of an encrypted dataset; deny cross-tenant access and parent linkage.'),
'TITAN-0012':('B02','tests/v2.test.mjs','node-tests.log','Calculate 179 MLP parameters, CNN feature map 4×4×4 and Transformer output 16×20; null architecture yields no stages.'),
'TITAN-0018':('A09','ml/test_engine.py','python-tests.log','Finite-difference independent numerical derivative checks for every parameter tensor in MLP, CNN and attention network; wrong derivative negative control.'),
'TITAN-0039':('A08','ml/test_engine.py','python-tests.log','Use actual quantized CNN weights to infer and deny mismatched tensor shape.'),
'TITAN-0277':('C01','tests/protocols.test.mjs','node-tests.log','Real local HTTP JSON-RPC initialize and initialized notification with protocol negotiation; deny unconfirmed call.'),
'TITAN-0290':('C02','tests/protocols.test.mjs','node-tests.log','Fetch actual agent card via HTTP, message peer and reject endpoint mismatch.'),
'TITAN-0311':('A01','ml/test_engine.py','python-tests.log','Train configurable multilayer multiclass dense network and reject hidden width zero.'),
'TITAN-0313':('A02','ml/test_engine.py','python-tests.log','Actual four-filter 3×3 CNN training and rejection of an incompatible kernel.'),
'TITAN-0438':('A06','ml/test_engine.py','python-tests.log','Resume exact optimizer and RNG from epoch five; weights match uninterrupted train; changed config rejected.')
}
# Validate identifiers and avoid mapping mismatched names (quantized derivative title checked below).
for row in rows:
 if row['id'] not in links or row['release']=='V3':continue
 test,source,log,criterion=links[row['id']]
 if row['id']=='TITAN-0039' and row['title']!='CPU prediction':continue
 row['status']='local_evidence'
 row.setdefault('evidence',[])
 evidence={'test':test,'source':source,'result':'evidence/v2/'+log,'scope':'Bounded local evidence; not independent individual or cumulative release acceptance','observedCriterion':criterion}
 if evidence not in row['evidence']:row['evidence'].append(evidence)
p.write_text(json.dumps(rows,indent=2)+'\n')
