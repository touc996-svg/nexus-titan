// Only internal SQL statements from TITAN are accepted. Values are always bound.
export function pgQuery(sql,params){
 if(typeof sql!=='string'||!Array.isArray(params)||!/^\s*(SELECT|INSERT|UPDATE|DELETE)\b/i.test(sql))throw Error('unsupported_runtime_sql')
 let count=0,quoted=false,out=''
 for(let i=0;i<sql.length;i++){
  const c=sql[i]
  if(c==="'"){
   out+=c
   if(quoted&&sql[i+1]==="'"){out+=sql[++i];continue}
   quoted=!quoted;continue
  }
  if(!quoted&&(c===';'||c==='$'||c==='"'||(c==='-'&&sql[i+1]==='-')||(c==='/'&&sql[i+1]==='*')))throw Error('unsupported_runtime_sql')
  if(!quoted&&c==='?'){out+='$'+(++count);continue}
  out+=c
 }
 if(quoted||count!==params.length)throw Error('runtime_sql_binding')
 if(/^\s*INSERT OR IGNORE INTO\b/i.test(out))out=out.replace(/^\s*INSERT OR IGNORE INTO\b/i,'INSERT INTO')+' ON CONFLICT DO NOTHING'
 return {text:out,values:params}
}
export function pgRow(row){
 if(!row)return undefined
 const p={...row}
 // PostgreSQL folds unquoted column aliases to lowercase.
 for(const [from,to] of [['avglatencyms','avgLatencyMs'],['externalcost','externalCost']])if(Object.hasOwn(p,from)){p[to]=p[from];delete p[from]}
 return p
}
