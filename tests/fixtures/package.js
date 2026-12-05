// Synthetic input for the package reader, state machine and browser tests.
// The files exist only in this Map, unless a test builds a temporary release.
export function fixture(schemaSet='1.0.0'){
  const files=new Map();
  const json=(path,value)=>files.set(path,Buffer.from(JSON.stringify(value,null,2)));
  const call=(name,params)=>({type:`core:${name}`,params});
  const definitions={};
  function define(path,doc){definitions[`${doc.kind}:${doc.id}`]=path;json(path,doc);}
  define('game.json',{kind:'game',id:'test',chapters:['chapter:one'],entryChapter:'chapter:one'});
  define('chapter.json',{kind:'chapter',id:'one',scenes:['scene:a','scene:b'],entryScene:'scene:a',
    profiles:['profile:fresh','profile:at-b'],entryProfile:'profile:fresh',flags:{armed:false}});
  for(const [id,scene,flags] of [['fresh','a',{}],['at-b','b',{armed:true}]])
    define(`profiles/${id}.json`,{kind:'profile',id,chapter:'chapter:one',scene:`scene:${scene}`,flags});
  define('location.json',{kind:'location',id:'shared',width:1000,height:500,background:'asset:plane'});
  define('arm.json',{kind:'event',id:'arm',once:true,effects:[call('set-flag',{key:'armed',value:true})]});
  const object=(id,x,y,action)=>({id,label:`button.${id}`,asset:'asset:switch',x,y,width:100,height:60,action});
  define('scenes/a.json',{kind:'scene',id:'a',title:'scene.a',location:'location:shared',objects:[
    object('switch',600,300,call('run-event',{event:'event:arm'})),
    {...object('exit',830,360,call('transition',{scene:'scene:b'})),when:call('flag',{key:'armed',value:true})}
  ]});
  define('scenes/b.json',{kind:'scene',id:'b',title:'scene.b',location:'location:shared',objects:[
    object('return',170,360,call('transition',{scene:'scene:a'})),object('finish',440,300,call('complete-chapter',{}))
  ]});
  const registry={};
  for(const [id,color] of [['plane','#24394d'],['switch','#f3bc61']]){
    const path=`assets/${id}.svg`;registry[`asset:${id}`]={category:'image',variants:[{path}]};
    files.set(path,Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="${color}"/></svg>`));
  }
  json('assets.json',registry);
  json('locales/en.json',{'scene.a':'Scene A','scene.b':'Scene B','button.switch':'Activate','button.exit':'Go to B',
    'button.return':'Return to A','button.finish':'Finish','engine.completed':'Completed'});
  json('manifest.json',{packageId:'test',packageVersion:'1.0.0',revision:'r1',schemaSet,entryGame:'game:test',definitions,
    requires:{major:1,minMinor:Number(schemaSet.split('.')[1]),capabilities:{
      'core:run-event':1,'core:set-flag':1,'core:flag':1,'core:transition':1,'core:complete-chapter':1
    }},assetRegistry:'assets.json',locales:{default:'en',files:{en:'locales/en.json'}}});
  return files;
}

export function edit(files,path,change){
  const value=JSON.parse(files.get(path));change(value);files.set(path,Buffer.from(JSON.stringify(value)));
}
