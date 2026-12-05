import {fixture,edit} from './package.js';

// Extra declarations for menu tests. No separate game or HTML entry.
export function uiFixture(version='1.9.0'){
  const files=fixture(version);
  edit(files,'game.json',g=>{g.title='title';g.hud={
    stylesheet:'ui.css',layout:{mode:'overlay'},
    buttons:{start:{command:'start'},open:{page:'drawer',label:'menu'},resume:{command:'resume'},
      active:{label:'active',visibleWhen:{type:'core:flag',params:{key:'armed',value:true}},
        action:{type:'core:feedback',params:{text:'active'}}}},
    menu:{pages:{home:{buttons:['start','open']},drawer:{title:'menu',buttons:[],...(version==='1.9.0'&&{presentation:'overlay'})},
      pause:{buttons:['resume','active']}}}
  };});
  edit(files,'manifest.json',m=>{m.requires.capabilities['core:feedback']=1;});
  edit(files,'locales/en.json',t=>Object.assign(t,{title:'Title',menu:'Menu',active:'Active'}));
  files.set('ui.css',Buffer.from(`
    .gd-ui [data-ui=home-menu] [data-command=start] {justify-self:end;width:45%}
    .gd-ui [data-ui=menu] {inline-size:38vw;transition:transform 150ms linear}
    .gd-ui [data-ui=home-menu] {background-image:url("asset:plane")}
    .gd-ui[data-ui=home] {animation:gd-test 60s linear infinite}
    @keyframes gd-test {from {background-position:0 0} to {background-position:10px 0}}
    @media (prefers-reduced-motion:reduce) {.gd-ui[data-ui=home] {animation:none}}
  `));
  return files;
}
