import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
export function scopedRegistry(registry,scope){
 assert.equal(registry.length,1000);const valid=new Set(registry.map(x=>x.id));assert.equal(valid.size,1000)
 const priority=new Set(scope.priorityIds),backlog=new Set(scope.backlogIds)
 assert.equal(scope.priorityIds.length,350);assert.equal(priority.size,350)
 assert.equal(scope.backlogIds.length,650);assert.equal(backlog.size,650)
 for(const id of priority)assert.ok(valid.has(id)&&!backlog.has(id))
 for(const id of backlog)assert.ok(valid.has(id)&&!priority.has(id))
 for(const x of registry)assert.ok(x.status!=='local_evidence'||priority.has(x.id),'existing_evidence_must_remain_priority:'+x.id)
 return registry.map(x=>({...x,deliveryScope:priority.has(x.id)?'priority':'backlog'}))
}
export function loadRegistry(){
 const registry=JSON.parse(readFileSync(new URL('../docs/capabilities.json',import.meta.url),'utf8'))
 const scope=JSON.parse(readFileSync(new URL('../docs/release-scope.json',import.meta.url),'utf8'))
 return scopedRegistry(registry,scope)
}
export function scopeSummary(registry){
 const priority=registry.filter(x=>x.deliveryScope==='priority')
 const evidence=priority.filter(x=>x.status==='local_evidence'||x.status==='local_acceptance').length
 const accepted=priority.filter(x=>x.releaseEligibility==='accepted').length
 return {total:registry.length,priority:priority.length,backlog:registry.length-priority.length,priorityEvidenceLinked:evidence,priorityWithoutEvidence:priority.length-evidence,priorityReleaseAccepted:accepted,scope:'Evidence links are not independent release acceptance; backlog is not disabled.'}
}
