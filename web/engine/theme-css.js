import {parse,walk,generate,clone,ident} from '../vendor/css-tree-3.1.0/csstree.esm.js';
import {EngineError,requireThat} from './diagnostics.js';

// Ordinary CSS declarations, but no imports, document-wide registrations or
// implicit resource loaders. Theme images use the same registry as scene art.
const functions=new Set(('var calc min max clamp env round mod rem abs sign pow sqrt hypot log exp sin cos tan asin acos atan atan2 '+
  'rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark '+
  'linear-gradient repeating-linear-gradient radial-gradient repeating-radial-gradient conic-gradient repeating-conic-gradient '+
  'translate translatex translatey translatez translate3d rotate rotatex rotatey rotatez rotate3d scale scalex scaley scalez scale3d '+
  'skew skewx skewy matrix matrix3d perspective cubic-bezier steps linear '+
  'repeat minmax fit-content blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia '+
  'inset circle ellipse polygon path counter counters').split(' '));

export function compileTheme(source,where,image){
  const fail=(msg,node)=>{throw new EngineError('HUD.CSS',msg,{...where,...(node?.loc&&{line:node.loc.start.line,column:node.loc.start.column})});};
  requireThat(new TextEncoder().encode(source).length<=131072,'HUD.CSS_SIZE','GUI stylesheet exceeds 128 KiB.',where);
  let ast;
  try{ast=parse(source,{positions:true,parseCustomProperty:true,onParseError(e){throw e;}});}
  catch(e){throw new EngineError('HUD.CSS',`Invalid GUI stylesheet: ${e.message}`,{...where,line:e.line,column:e.column});}
  const images=new Set(),names=new Set();
  walk(ast,function(n){
    if(n.type==='Raw')fail('Unsupported or malformed CSS syntax.',n);
    if(n.type==='Atrule'){
      const name=n.name.toLowerCase();
      if(!['media','supports','keyframes','starting-style'].includes(name)||!n.block)fail(`Unsupported theme at-rule @${n.name}.`,n);
      if(name==='keyframes'){
        const key=n.prelude&&generate(n.prelude);
        if(this.atrule||this.rule||!key||!/^gd-[a-z][a-z0-9-]*$/.test(key)||names.has(key))fail('Use a unique top-level @keyframes gd-name.',n);
        names.add(key);
      }
    }
    if(n.type==='Declaration'&&n.important)fail('Theme overrides use a cascade layer; remove !important.',n);
    if(n.type==='Url'){
      if(!/^asset:[a-z][a-z0-9-]*$/.test(n.value))fail('Use url("asset:id") for a registered local image.',n);
      image(n.value,{...where,line:n.loc.start.line});images.add(n.value);
    }
    if(n.type==='Function'&&!functions.has(ident.decode(n.name).toLowerCase()))fail(`Unsupported theme function ${n.name}().`,n);
  });
  return {images:[...images],render(scope,urls){
    const sheet=clone(ast),keys=[];
    walk(sheet,function(n){
      // Inside @scope, `.gd-ui button` would look for a *second* .gd-ui
      // below the scope root. Bind the public root selector to that root.
      if(n.type==='ClassSelector'&&n.name==='gd-ui'){n.type='PseudoClassSelector';n.name='scope';n.children=null;}
      if(n.type==='Url'){
        const url=urls.get(n.value);
        if(url)n.value=url;else{n.type='Identifier';n.name='none';delete n.value;}
      }
      if(n.type==='Identifier'&&names.has(n.name)&&(this.atrulePrelude&&this.atrule?.name.toLowerCase()==='keyframes'||
          /^(animation(-name)?$|--)/i.test(this.declaration?.property??'')))n.name=`${scope}-${n.name}`;
    });
    sheet.children.forEach((rule,item,list)=>{
      if(rule.type==='Atrule'&&rule.name.toLowerCase()==='keyframes'){keys.push(generate(rule));list.remove(item);}
    });
    return `@layer gd-content {${keys.join('')} @scope (.gd-ui[data-gd-skin="${scope}"]) to (.gd-ui) {${generate(sheet)}}}`;
  }};
}
