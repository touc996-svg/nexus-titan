// Synthetic, deterministic fixture: hand-defined binary boundary, independently generated disjoint splits.
// Not a production or external benchmark.
export function fixture(){
 const rows=(offset,n)=>Array.from({length:n},(_,i)=>{
  const k=offset+i, sign=k%2?1:-1, x=sign*(.4+(k%13)*.12), y=((k%17)-8)*.06+k*.0001;
  return {x:[x,y],y:Number(x+y>0)}
 })
 return {dataset:{provenance:'TITAN synthetic boundary x0+x1>0; generated disjoint indexed examples',license:'CC0 synthetic fixture',authorizedForTraining:true,synthetic:true,train:rows(0,80),validation:rows(80,24),holdout:rows(104,24)},architecture:{inputs:2,hidden:6,activation:'tanh',optimizer:'momentum',loss:'binary-cross-entropy'},parameters:{seed:42,epochs:70,learningRates:[.025,.08],patience:12}}
}
