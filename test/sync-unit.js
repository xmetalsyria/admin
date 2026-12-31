const fs=require('fs'),vm=require('vm');
const src=fs.readFileSync('/workspace/xm/js/local-sync.js','utf8');
const sandbox={window:{dispatchEvent(){},addEventListener(){}},console,Set,Map,Object,JSON,Date,Number,String,Array,Math,Promise,CustomEvent:function(){},clearTimeout,setTimeout};
sandbox.window.CustomEvent=sandbox.CustomEvent;
vm.createContext(sandbox);
vm.runInContext(src,sandbox,{filename:'local-sync.js'});
const S=sandbox.window.XMetalLocalSync;
let pass=0,fail=0;
function eq(name,a,b){const ok=JSON.stringify(a)===JSON.stringify(b); if(ok){pass++;}else{fail++;console.log('FAIL',name,'got',JSON.stringify(a),'want',JSON.stringify(b));}}
const H=(o)=>S.hashData(o);
function keys(arr){return arr.map(x=>typeof x==='string'?x:x.key).sort();}

// 1 new local doc -> push
S.setShadowEntries({});
let p=S.planFor({'items/a':{name:'A',updatedAt:1}},{});
eq('new local pushes',keys(p.push),['items/a']);
eq('new local shadow',p.shadow['items/a'],H({name:'A',updatedAt:1}));

// 2 new cloud doc -> pull
S.setShadowEntries({});
p=S.planFor({},{'items/b':{name:'B',updatedAt:1}});
eq('new cloud pulls',keys(p.pull),['items/b']);

// 3 identical -> nothing
const d={name:'X',updatedAt:5};
S.setShadowEntries({});
p=S.planFor({'items/x':d},{'items/x':d});
eq('identical nothing',[p.push.length,p.pull.length],[0,0]);
eq('identical shadow set',p.shadow['items/x'],H(d));

// 4 cloud changed only
const old={name:'X',updatedAt:1}, newer={name:'X2',updatedAt:2};
S.setShadowEntries({'items/x':H(old)});
p=S.planFor({'items/x':old},{'items/x':newer});
eq('cloud-only change pulls',keys(p.pull),['items/x']);
eq('cloud-only no push',p.push.length,0);

// 5 local changed only
S.setShadowEntries({'items/x':H(old)});
p=S.planFor({'items/x':newer},{'items/x':old});
eq('local-only change pushes',keys(p.push),['items/x']);

// 6 conflict, local newer
S.setShadowEntries({'items/x':H({name:'base',updatedAt:1})});
p=S.planFor({'items/x':{name:'local',updatedAt:9}},{'items/x':{name:'cloud',updatedAt:3}});
eq('conflict local newer pushes',keys(p.push),['items/x']);
eq('conflict counted',p.conflicts,1);

// 7 conflict, cloud newer
S.setShadowEntries({'items/x':H({name:'base',updatedAt:1})});
p=S.planFor({'items/x':{name:'local',updatedAt:2}},{'items/x':{name:'cloud',updatedAt:3}});
eq('conflict cloud newer pulls',keys(p.pull),['items/x']);

// 8 local deleted -> delete cloud
S.setShadowEntries({'items/x':H(old)});
p=S.planFor({},{'items/x':old});
eq('local delete removes cloud',keys(p.deleteCloud),['items/x']);
eq('local delete shadow cleared',p.shadow['items/x'],undefined);

// 9 cloud deleted -> delete local
S.setShadowEntries({'items/x':H(old)});
p=S.planFor({'items/x':old},{});
eq('cloud delete removes local',keys(p.deleteLocal),['items/x']);

// 10 re-created locally after cloud delete -> push
S.setShadowEntries({'items/x':H(old)});
p=S.planFor({'items/x':{name:'again',updatedAt:7}},{});
eq('recreated local pushes',keys(p.push),['items/x']);

// 11 upload mode replaces cloud
S.setShadowEntries({});
p=S.planFor({'items/a':{n:1}},{'items/b':{n:2}},'local-wins');
eq('upload pushes local',keys(p.push),['items/a']);
eq('upload deletes cloud',keys(p.deleteCloud),['items/b']);

// 12 download mode replaces local
S.setShadowEntries({});
p=S.planFor({'items/a':{n:1}},{'items/b':{n:2}},'cloud-wins');
eq('download pulls cloud',keys(p.pull),['items/b']);
eq('download deletes local',keys(p.deleteLocal),['items/a']);

// 13 subcollection keys survive
S.setShadowEntries({});
p=S.planFor({'balanceVerifications/v1/details/d1':{amount:5}},{});
eq('subcollection key pushes',keys(p.push),['balanceVerifications/v1/details/d1']);

// 14 timestamps normalise (Firestore Timestamp vs millis produce the same hash)
const tsObj={seconds:1700000000,nanoseconds:0};
eq('timestamp hash equals millis',H({updatedAt:tsObj}),H({updatedAt:1700000000000}));

// 15 settings doc with nested objects compares stably
const n1={a:{b:1,c:[1,2]}},n2={a:{c:[1,2],b:1}};
eq('key order does not matter',H(n1),H(n2));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
