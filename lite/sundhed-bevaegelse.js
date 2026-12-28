// Local exercise motion and combat drill visuals. Educational 2D illustrations only.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const MOVES = {
  squat:["Squat","Sænk og rejs dig kontrolleret. Hold hele foden i gulvet."],
  kropssquat:["Squat","Sænk og rejs dig kontrolleret. Hold hele foden i gulvet."],
  armboej:["Armbøjning","Hold kroppen stabil, mens albuerne bøjes og strækkes."],
  baenkpres:["Pres","Sænk kontrolleret og pres op. Brug sikkerhedsbøjler eller en makker."],
  curl:["Curl","Bøj albuen uden at svinge overkroppen."],
  hammer:["Hammercurl","Hold håndfladerne mod hinanden."],
  doedloeft:["Hoftehængsel","Skub hoften bagud og hold belastningen tæt på kroppen."],
  rdl:["Rumænsk dødløft","Skub hoften bagud med let bøjede knæ og ret ryg."],
  hipthrust:["Hip thrust","Løft hoften ved at spænde balderne."],
  haeng:["Kropshævning","Træk kroppen op og sænk kontrolleret uden at svinge."],
  nedtraek:["Nedtræk","Træk mod øvre bryst og slip langsomt op."],
  lunges:["Udfald","Sænk kroppen lodret og hold forreste knæ stabilt."]
};
export function bevaegelse(e) {
  const item = MOVES[e.id] || ["Bevægelsesvisning","Illustrationen viser bevægelsesrytmen. Brug trinlisten nedenfor til teknik."];
  const move = MOVES[e.id] ? e.id : "generic";
  return '<section class="sh-motion-card"><div class="sh-motion-head"><div><b>Se bevægelsen</b><small>2D-animation · pædagogisk illustration</small></div><span class="sh-motion-tag">ANIMATION</span></div><div class="sh-motion" data-move="'+esc(move)+'" role="img" aria-label="'+esc(item[0])+' vist som animeret figur"><svg viewBox="0 0 300 170" aria-hidden="true"><path class="sh-motion-floor" d="M22 145H278"/><g class="sh-motion-ghost"><circle cx="150" cy="37" r="13"/><path d="M150 51L150 96M150 65L119 83M150 65L181 83M150 96L130 137M150 96L170 137"/></g><g class="sh-athlete"><circle class="sh-motion-head" cx="150" cy="35" r="12"/><path class="sh-motion-body" d="M150 49L150 94"/><path class="sh-motion-limb sh-motion-arm-a" d="M150 62L116 81"/><path class="sh-motion-limb" d="M150 62L184 81"/><path class="sh-motion-limb" d="M150 94L130 137M150 94L170 137"/></g></svg></div><p>'+esc(item[1])+'</p><button type="button" class="btn sub sm" data-do="motiontoggle">Pause animation</button></section>';
}
const DRILLS = {
 boksning:[
  {title:"Jab → Cross",prompt:"Partneren står i lang afstand med hænderne oppe. Hvad gør du først?",choices:["Jab ind, hold guard og flyt dig ud af linjen","Gå lige frem med hænderne nede","Bliv stående efter kombinationen"],best:0,feedback:["Godt valg: jabben måler afstand, cross følger, og du afslutter med en vinkel ud til siden.","Du går ind uden beskyttelse. Genstart med afstand og guard.","Afslut med balance og bevægelse."]},
  {title:"Forsvar mod jab",prompt:"En træningspartner sender en rolig jab mod din guard. Hvilken reaktion træner du?",choices:["Parér let og hold den anden hånd ved kinden","Luk øjnene og drej ryggen til","Læn hovedet langt bagud uden fodarbejde"],best:0,feedback:["Godt: lille parering, høj guard og klar position til at bevæge dig væk.","Hold øjnene på partneren og beskyt dig.","Store tilbagelæn kan ødelægge balancen. Træn små bevægelser."]},
  {title:"Afslut kombination",prompt:"Du har kastet jab-cross på sandsæk. Hvad gør du efter sidste slag?",choices:["Hænderne hjem, vinkel ud og genfind afstand","Sænk hænderne og kig væk","Bliv stående tæt på sækken"],best:0,feedback:["Præcis: guard tilbage, kontrolleret pivot og klar til næste sekvens.","Hænderne skal hjem igen med det samme.","Skab plads og balance efter kombinationen."]}
 ],
 mma:[
  {title:"Forsvar mod nedtagning",prompt:"Partneren skifter niveau og går ind til en kontrolleret single-leg-drill. Hvad træner du?",choices:["Sprawl/hoftetryk, stabil base og skab afstand","Stå oprejst og kryds fødderne","Vend ryggen til"],best:0,feedback:["Godt grundprincip: hofterne væk, stabil base og kontrolleret afstand. Træn langsomt med coach.","En krydset base gør balancen sårbar.","Vend ikke ryggen til. Bevar overblik og arbejd med sikker position."]},
  {title:"Rejs dig fra gulvet",prompt:"Du starter siddende med partneren foran dig i en kontrolleret grappling-drill. Hvad er første prioritet?",choices:["Skab ramme og afstand, beskyt hovedet og rejs dig teknisk","Skub med strakte arme uden base","Kig væk og rejs dig hurtigt"],best:0,feedback:["Godt: ramme, afstand og teknisk stand-up med øjne på partneren.","Byg en stabil ramme og base.","Hold visuel kontakt og rejs dig i balance."]},
  {title:"Kontrol i clinch",prompt:"I let clinch-træning forsøger partneren at få bedre position. Hvad prioriterer du?",choices:["Hold posture, indvendig position og rolig balance","Bøj dig forover og træk med armene alene","Ryk ukontrolleret i nakken"],best:0,feedback:["Godt: posture og position før kraft. Arbejd roligt og med aftalte greb.","Arme alene bliver hurtigt trætte. Brug ben og balance.","Undgå ryk i nakke og hoved. Aftal intensitet med træneren."]}
 ]
};
export function kampHTML(mode, round, choice) {
 const kind=mode==="mma"?"mma":"boksning", drills=DRILLS[kind], index=Math.max(0,Math.min(drills.length-1,round)), d=drills[index], chosen=Number.isInteger(choice)?choice:-1;
 const feedback=chosen>=0?d.feedback[chosen]:"";
 return '<div class="sh-combat"><div class="sh-combat-scene" data-combat="'+kind+'" role="img" aria-label="'+kind+' træningssimulation med to figurer"><svg viewBox="0 0 340 190" aria-hidden="true"><path class="sh-combat-mat" d="M14 158H326"/><g class="sh-fighter sh-fighter-a"><circle cx="92" cy="49" r="12"/><path d="M92 62L92 112M92 77L66 91M92 77L118 90M92 112L75 153M92 112L109 153"/></g><g class="sh-fighter sh-fighter-b"><circle cx="248" cy="49" r="12"/><path d="M248 62L248 112M248 77L222 90M248 77L274 91M248 112L231 153M248 112L265 153"/></g><path class="sh-combat-distance" d="M130 112H210"/><text x="170" y="24" text-anchor="middle">'+(kind==="mma"?"MMA DRILL":"BOXING DRILL")+'</text></svg></div><div class="sh-combat-progress"><span>Situation '+(index+1)+' af '+drills.length+'</span><span>'+(kind==="mma"?"MMA":"Boksning")+'</span></div><h4>'+esc(d.title)+'</h4><p>'+esc(d.prompt)+'</p><div class="sh-combat-choices">'+d.choices.map((v,i)=>'<button type="button" class="sh-combat-choice '+(chosen===i?"selected":"")+'" data-do="kampvalg:'+i+'" aria-pressed="'+(chosen===i)+'"><span>'+String.fromCharCode(65+i)+'</span>'+esc(v)+'</button>').join("")+'</div>'+(feedback?'<div class="sh-combat-feedback '+(chosen===d.best?"good":"coach")+'"><b>'+(chosen===d.best?"Godt valg":"Trænerens feedback")+'</b><p>'+esc(feedback)+'</p></div>':"")+'<div class="sh-kn"><button type="button" class="btn sub" data-do="kampnaeste" '+(chosen<0?"disabled":"")+'>'+(index===drills.length-1?"Start forfra":"Næste situation")+'</button><button type="button" class="btn ghost" data-do="kampnulstil">Nulstil</button></div><p class="muted">Regelbaseret træningssimulation – ikke en AI-modstander eller vurdering af din teknik. Træn med passende beskyttelse og kvalificeret træner; aftal intensitet og stop ved smerte.</p></div>';
}
