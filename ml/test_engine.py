import unittest, copy, numpy as np
from ml.engine import Network,Tokenizer,train,predict,attention,cross_entropy,validate,digest,quantize,dequantize
from ml.fixtures import config

class ModelAcceptance(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
    cls.configs={k:config(k) for k in ('mlp','cnn','transformer')}
    cls.results={k:train(c) for k,c in cls.configs.items()}
 def test_A01_multilayer_mlp(self):
    c=self.configs['mlp']; r=self.results['mlp']; self.assertEqual(len(r['artifact']['weights']['w1']),12);self.assertGreater(r['manifest']['results']['holdout']['accuracy'],.9)
    bad=copy.deepcopy(c);bad['architecture']['hidden']=[0];self.assertRaisesRegex(ValueError,'invalid_mlp',validate,bad)
 def test_A02_convolution_shape_and_training(self):
    c=self.configs['cnn'];r=self.results['cnn'];self.assertEqual(np.array(r['artifact']['weights']['conv']).shape,(4,3,3));self.assertGreater(r['manifest']['results']['holdout']['accuracy'],.9)
    bad=copy.deepcopy(c);bad['architecture']['kernel']=8;self.assertRaisesRegex(ValueError,'invalid_cnn',validate,bad)
 def test_A03_transformer_causal_language_learning(self):
    c=self.configs['transformer'];r=self.results['transformer'];m=r['manifest']['results'];self.assertLess(m['holdout']['loss'],m['initialHoldout']['loss']);self.assertLess(m['holdout']['loss'],m['baselineLoss'])
    p=predict(r['artifact'],{'prompt':'a x a','maxNewTokens':10});self.assertGreater(p['generatedTokens'],0)
    bad=copy.deepcopy(c);bad['architecture']['heads']=3;self.assertRaisesRegex(ValueError,'invalid_transformer',validate,bad)
 def test_A04_training_only_tokenizer(self):
    tok=Tokenizer(['abc']); self.assertEqual(tok.encode('a🦋'),[2,4,1,3]);self.assertEqual(tok.decode(tok.encode('abc')),'abc')
    self.assertRaisesRegex(ValueError,'invalid_vocabulary',Tokenizer,vocabulary=['a','a'])
 def test_A05_dataset_normalized_contamination(self):
    c=copy.deepcopy(self.configs['transformer']);c['dataset']['holdout'][0]=' '+c['dataset']['train'][0].upper()+' ';self.assertRaisesRegex(ValueError,'duplicate_or_contaminated',validate,c)
    self.assertEqual(len(set(self.results['transformer']['manifest']['splitFingerprints'].values())),3)
 def test_A06_resume_optimizer_rng_exact(self):
    c=copy.deepcopy(self.configs['mlp']);c['training']['epochs']=10
    saves=[];full=train(c,emit=saves.append);resumed=train(c,resume=saves[0])
    self.assertEqual(digest(full['artifact']['weights']),digest(resumed['artifact']['weights']));self.assertEqual(resumed['manifest']['checkpoint']['resumedEpoch'],5)
    bad=copy.deepcopy(c);bad['training']['seed']+=1;self.assertRaisesRegex(ValueError,'checkpoint_config_mismatch',train,bad,saves[0])
 def test_A07_causal_attention_probabilities(self):
    r=self.results['transformer'];a=attention(r['artifact'],'a x a');m=np.asarray(a['heads']);self.assertEqual(m.shape[0],2);np.testing.assert_allclose(m.sum(axis=-1),1,atol=1e-12);np.testing.assert_allclose(np.triu(m,1),0,atol=1e-12)
    self.assertRaisesRegex(ValueError,'transformer_required',attention,self.results['mlp']['artifact'],'abc')
 def test_A08_quantized_inference_and_shape_denial(self):
    r=self.results['cnn'];x=self.configs['cnn']['dataset']['holdout'][0]['x'];self.assertEqual(predict(r['artifact'],x,True)['class'],predict(r['artifact'],x)['class']);self.assertGreater(r['manifest']['results']['quantizedHoldout']['accuracy'],.9)
    self.assertRaisesRegex(ValueError,'invalid_inference_tensor',predict,r['artifact'],[1,2],True)
 def test_A09_gradient_finite_difference(self):
    # Independent numerical central-difference derivative, not shared backward code.
    rng=np.random.default_rng(11);cases=[(self.configs['mlp']['architecture'],rng.normal(size=(2,3)),np.array([0,1]),0),(self.configs['cnn']['architecture'],rng.normal(size=(2,6,6)),np.array([0,1]),0),(self.configs['transformer']['architecture'],np.array([[2,4,5,6],[2,6,5,4]]),np.array([[4,5,6,3],[6,5,4,3]]),12)]
    for a,x,y,v in cases:
      net=Network(a,np.random.default_rng(12),v);logits,cache=net.forward(x);_,_,g,_=cross_entropy(logits,y);gr=net.backward(g,cache)
      for name in net.p:
        ix=np.unravel_index(np.argmax(np.abs(gr[name])),gr[name].shape);old=net.p[name][ix];eps=1e-5
        net.p[name][ix]=old+eps;plus=cross_entropy(net.forward(x)[0],y)[0]
        net.p[name][ix]=old-eps;minus=cross_entropy(net.forward(x)[0],y)[0];net.p[name][ix]=old
        self.assertAlmostEqual((plus-minus)/(2*eps),gr[name][ix],places=5,msg=a['kind']+' '+name)
    # Negative control: deliberately wrong derivative must not satisfy tolerance.
    self.assertGreater(abs((plus-minus)/(2*eps)-(gr[name][ix]+.01)),.001)
 def test_A10_dataset_rights_and_nonfinite(self):
    c=copy.deepcopy(self.configs['mlp']);c['dataset']['authorized']=False;self.assertRaisesRegex(ValueError,'dataset_authorization',validate,c)
    c=copy.deepcopy(self.configs['mlp']);c['dataset']['train'][0]['x'][0]=float('nan');self.assertRaisesRegex(ValueError,'invalid_tensor',validate,c)


class OptimizationAcceptance(unittest.TestCase):
 def test_A11_low_rank_frozen_base_adaptation(self):
    from ml.adapt import adapt_transformer,adapted_config
    cfg=config('transformer');base=train(cfg);base['artifactSha256']=digest(base['artifact']);before=digest(base['artifact'])
    out=adapt_transformer(base,cfg,adapted_config(cfg))
    self.assertEqual(digest(base['artifact']),before);self.assertLess(out['manifest']['adaptedHoldout']['loss'],out['manifest']['baseHoldout']['loss'])
    self.assertEqual(out['adapter']['rank'],2);self.assertEqual(out['artifact']['weights']['emb'],base['artifact']['weights']['emb'])
    self.assertRaisesRegex(ValueError,'adapter_contamination',adapt_transformer,base,cfg,cfg)
 def test_A12_distillation_student_compression(self):
    from ml.adapt import distill_mlp
    cfg=config('mlp');teacher=train(cfg);teacher['artifactSha256']=digest(teacher['artifact']);out=distill_mlp(teacher,cfg)
    self.assertLess(out['manifest']['studentParameters'],out['manifest']['teacherParameters']);self.assertGreater(out['manifest']['studentHoldout']['accuracy'],.8)
    self.assertRaisesRegex(ValueError,'teacher_architecture',distill_mlp,teacher,config('cnn'))

if __name__=='__main__':unittest.main(verbosity=2)
