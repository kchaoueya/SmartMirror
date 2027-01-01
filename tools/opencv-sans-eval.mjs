// OpenCV.js sans génération de code : sa version compilée fabrique 4 fonctions avec « new Function(texte) »,
// ce qu'une politique de sécurité stricte interdit (il faudrait autoriser 'unsafe-eval' pour tout le site).
// On les remplace par des fonctions ordinaires qui font la même chose. Le fichier d'origine
// (src/assets/lib/opencv.js) n'est pas modifié : vite.config.mjs applique ceci en le servant et au build.

/** [nom, début du passage d'origine, fin (exclue), remplacement] */
const PATCHES = [
  ['createNamedFunction', 'return new Function("body",', 'function extendError(',
    'return {[name]:function(){"use strict";return body.apply(this,arguments)}}[name]}'],

  ['makeDynCaller', 'var args=[];for(var i=1;i<signature.length;++i){args.push("a"+i)}', 'var fp;if(Module["FUNCTION_TABLE_"+signature]',
    'return function(){return dynCall.apply(null,[rawFunction].concat(Array.prototype.slice.call(arguments,0,signature.length-1)))}}'],

  // Appel d'une fonction C++ : conversion des arguments, appel, nettoyage, conversion du résultat.
  ['craftInvokerFunction', 'var returns=argTypes[0].name!=="void";var argsList="";', 'function heap32VectorToArray(',
    `var returns=argTypes[0].name!=="void";var expected=argCount-2;argTypes=argTypes.slice();
return function(){
  if(arguments.length!==expected){throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+expected+" args!")}
  var destructors=needsDestructorStack?[]:null;var wired=[cppTargetFunc];
  if(isClassMethodFunc){wired.push(argTypes[1].toWireType(destructors,this))}
  for(var i=0;i<expected;++i){wired.push(argTypes[i+2].toWireType(destructors,arguments[i]))}
  var rv=cppInvokerFunc.apply(null,wired);
  if(needsDestructorStack){runDestructors(destructors)}
  else{for(var i=isClassMethodFunc?1:2;i<argCount;++i){if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(wired[isClassMethodFunc?i:i-1])}}}
  if(returns){return argTypes[0].fromWireType(rv)}
}}
`],

  // Appel d'une méthode JavaScript depuis le C++.
  ['emval_get_method_caller', 'var signatureName=retType.name+"_$"', 'function __emval_get_property(',
    `var invokerFunction=function(handle,name,destructors,args){
  var values=[];var offset=0;
  for(var i=0;i<argCount-1;++i){values.push(types[i+1].readValueFromPointer(args+offset));offset+=types[i+1]["argPackAdvance"]}
  var rv=handle[name].apply(handle,values);
  for(var i=0;i<argCount-1;++i){if(types[i+1]["deleteObject"]){types[i+1].deleteObject(values[i])}}
  if(!retType.isVoid){return retType.toWireType(destructors,rv)}
};return __emval_addMethodCaller(invokerFunction)}`],
];

/**
 * @param {string} source  contenu d'opencv.js
 * @returns {string}
 * @throws si OpenCV.js a changé de version et qu'un passage attendu est introuvable
 */
export function opencvWithoutEval(source) {
  let out = source;
  for (const [name, from, to, code] of PATCHES) {
    const start = out.indexOf(from);
    const end = out.indexOf(to, start);
    if (start < 0 || end < 0 || out.indexOf(from, start + 1) >= 0) throw new Error(`OpenCV.js : « ${name} » introuvable, adapter tools/opencv-sans-eval.mjs`);
    out = out.slice(0, start) + code + out.slice(end);
  }
  if (/new Function\(|new_\(Function/.test(out)) throw new Error('OpenCV.js génère encore du code : compléter tools/opencv-sans-eval.mjs');
  return out;
}
