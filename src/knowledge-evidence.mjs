// Tenant-scoped provenance receipts for stored revisions. No external retrieval.
import {sha} from './store.mjs'
import {requireAccess} from './errors.mjs'
import {document} from './knowledge.mjs'
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const id=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x)
const refs=(s,u)=>s.all('SELECT id,digest FROM knowledge_documents WHERE tenant=? AND NOT EXISTS(SELECT 1 FROM knowledge_documents c WHERE c.tenant=knowledge_documents.tenant AND c.parent=knowledge_documents.id) ORDER BY id',u.tenant)
export function verifyChunk(s,u,b){
 requireAccess(id(b.documentId)&&hex(b.documentDigest)&&hex(b.chunkDigest)&&Number.isInteger(b.offset)&&b.offset>=0&&Number.isInteger(b.length)&&b.length>=1&&b.length<=1400,'chunk_receipt')
 return s.tx(()=>{const d=document(s,u,b.documentId);requireAccess(b.offset+b.length<=d.text.length,'chunk_bounds')
 const expected=sha(d.text.slice(b.offset,b.offset+b.length)),current=!s.get('SELECT id FROM knowledge_documents WHERE tenant=? AND parent=?',u.tenant,d.id)
 const verified=d.digest===b.documentDigest&&expected===b.chunkDigest,receipt={documentId:d.id,revision:d.revision,documentDigest:d.digest,offset:b.offset,length:b.length,verified,current,scope:'Exact stored UTF-16 character range and SHA-256; does not verify factual truth.'}
 s.audit(u.tenant,u.id,'knowledge.chunk_verified',sha(receipt));return receipt})
}
export function knowledgeFreshness(s,u){
 return s.tx(()=>{const current=refs(s,u),digest=sha(current),ids=new Set(current.map(x=>x.id)),docs=s.all('SELECT id,title,revision,parent,created,digest FROM knowledge_documents WHERE tenant=? ORDER BY created DESC,id',u.tenant),indexes=s.all('SELECT id,revision,corpus_digest,created FROM semantic_indexes WHERE tenant=? ORDER BY revision DESC',u.tenant).map(x=>({id:x.id,revision:x.revision,created:x.created,current:x.corpus_digest===digest,corpusDigest:x.corpus_digest}))
 return {corpusDigest:digest,currentDocuments:current.length,priorRevisions:docs.length-current.length,documents:docs.map(x=>({...x,current:ids.has(x.id)})),indexes,staleIndexes:indexes.filter(x=>!x.current).length,scope:'Index freshness relative to stored current corpus; external source freshness not established.'}})
}
export function exportDocument(s,u,b){
 requireAccess(u.role==='manager'&&b.confirm===true,'knowledge_export_approval',403)
 requireAccess(id(b.id),'document_id')
 return s.tx(()=>{const d=document(s,u,b.id),receipt={document:d,exportDigest:sha(d),scope:'Explicitly authorized single tenant document revision; downstream redistribution is not licensed by this export.'};s.audit(u.tenant,u.id,'knowledge.exported',receipt.exportDigest);return receipt})
}
