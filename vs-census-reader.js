/* VS census reader (2026-12-16). Reads a census from a photo/screenshot (OCR),
   PDF, Excel/CSV or typed text, in the browser, and groups employees with their
   spouse and children. Shared by /hvac-quote; the admin portal carries the
   same parser in its census quote tool.
   window.VSCensus.read(file, say) -> Promise<[{text, type, people:[{name,dob,gender,age,rel,state}]}]>
   window.VSCensus.fromText(text)  -> same, from typed or pasted text */
(function(){
var VCP=(function(){
    var MON={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,sept:9,oct:10,nov:11,dec:12};
    function p2(n){return (n<10?"0":"")+n;}
    function yy(y){y=+y;if(y>=100)return y;var c=new Date().getFullYear()%100;return y>c?1900+y:2000+y;}
    function ok(m,d,y){return m>=1&&m<=12&&d>=1&&d<=31&&y>=1900&&y<=new Date().getFullYear()+1;}
    function fmt(m,d,y){return p2(m)+"/"+p2(d)+"/"+y;}
    /* every date pattern we accept, global, with a converter */
    var DATE_RES=[
      [/\b(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/g,function(a){return [+a[2],+a[3],+a[1]];}],
      [/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4}|\d{2})\b/g,function(a){return [+a[1],+a[2],yy(a[3])];}],
      [/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi,function(a){return [MON[a[1].toLowerCase()],+a[2],+a[3]];}],
      [/\b(\d{1,2})[\s\-](jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?[\s\-,]+(\d{4}|\d{2})\b/gi,function(a){return [MON[a[2].toLowerCase()],+a[1],yy(a[3])];}]
    ];
    function findDates(s){
      var out=[];s=String(s||"");
      DATE_RES.forEach(function(x){x[0].lastIndex=0;var a;while((a=x[0].exec(s))){var v=x[1](a);if(ok(v[0],v[1],v[2])&&!out.some(function(o){return a.index<o.end&&a.index+a[0].length>o.start;}))out.push({start:a.index,end:a.index+a[0].length,v:fmt(v[0],v[1],v[2])});}});
      return out.sort(function(a,b){return a.start-b.start;});
    }
    function excelDate(n){var d=new Date(Math.round((n-25569)*864e5));return fmt(d.getUTCMonth()+1,d.getUTCDate(),d.getUTCFullYear());}
    function dobOf(v){
      if(v==null||v==="")return "";
      if(v instanceof Date&&!isNaN(v))return fmt(v.getMonth()+1,v.getDate(),v.getFullYear());
      if(typeof v==="number"&&v>3000&&v<80000)return excelDate(v);
      var f=findDates(String(v));return f.length?f[0].v:"";
    }
    var REL_SP=/\b(spouse|sp|wife|husband|partner|domestic\s+partner|dp)\b/i;
    var REL_CH=/\b(child|children|ch|son|daughter|dependent|dependant|dep|kid|stepchild|step\s*child|ward)\b/i;
    var REL_EE=/\b(employee|subscriber|self|ee|emp|member|primary|insured|owner|eo)\b/i;
    function relOf(s){s=String(s||"");if(REL_SP.test(s))return "spouse";if(REL_CH.test(s))return "child";if(REL_EE.test(s))return "employee";return "";}
    function genderOf(s){s=String(s||"").trim();var m=/\b(female|male|woman|man|f|m)\b/i.exec(s);if(!m)return "";var g=m[1].toLowerCase();return g==="female"||g==="f"||g==="woman"?"Female":"Male";}
    function title(s){return s.replace(/\b([a-z])([a-z']*)/gi,function(_,a,b){return a.toUpperCase()+b.toLowerCase();});}
    function cleanName(s){
      s=String(s||"").replace(/\(.*?\)/g," ");
      s=s.replace(REL_SP," ").replace(REL_CH," ").replace(/\b(employee|subscriber|self|member|primary|insured|owner|relationship|relation|dob|d\.o\.b|birth|date|of|name|gender|sex|age|female|male|tier|coverage)\b/gi," ");
      s=s.replace(/[^A-Za-zÀ-ÿ'’\-.,\s]/g," ").replace(/\s+/g," ").trim().replace(/^[,.\-\s]+|[,.\-\s]+$/g,"");
      if(/^[A-Za-zÀ-ÿ'’\-]+,\s*[A-Za-zÀ-ÿ'’\-]+(\s+[A-Za-z]\.?)?$/.test(s)){var p=s.split(/,\s*/);s=p[1]+" "+p[0];}
      s=s.replace(/,/g," ").replace(/\s+/g," ").trim();
      if(!/[A-Za-zÀ-ÿ]{2,}/.test(s))return "";
      if(s===s.toUpperCase()||s===s.toLowerCase())s=title(s);
      return s;
    }
    /* one person out of a chunk of text */
    var STATES={AL:"Alabama",AK:"Alaska",AZ:"Arizona",AR:"Arkansas",CA:"California",CO:"Colorado",CT:"Connecticut",DE:"Delaware",DC:"District of Columbia",FL:"Florida",GA:"Georgia",HI:"Hawaii",ID:"Idaho",IL:"Illinois",IN:"Indiana",IA:"Iowa",KS:"Kansas",KY:"Kentucky",LA:"Louisiana",ME:"Maine",MD:"Maryland",MA:"Massachusetts",MI:"Michigan",MN:"Minnesota",MS:"Mississippi",MO:"Missouri",MT:"Montana",NE:"Nebraska",NV:"Nevada",NH:"New Hampshire",NJ:"New Jersey",NM:"New Mexico",NY:"New York",NC:"North Carolina",ND:"North Dakota",OH:"Ohio",OK:"Oklahoma",OR:"Oregon",PA:"Pennsylvania",RI:"Rhode Island",SC:"South Carolina",SD:"South Dakota",TN:"Tennessee",TX:"Texas",UT:"Utah",VT:"Vermont",VA:"Virginia",WA:"Washington",WV:"West Virginia",WI:"Wisconsin",WY:"Wyoming",PR:"Puerto Rico"};
    var SNAMES={};Object.keys(STATES).forEach(function(k){SNAMES[STATES[k].toLowerCase()]=k;});
    function stateOf(v){v=String(v==null?"":v).trim();if(!v)return "";var u=v.toUpperCase();if(/^[A-Z]{2}$/.test(u)&&STATES[u])return u;return SNAMES[v.toLowerCase()]||"";}
    /* a state code in loose text: after a ZIP ("07083 NJ") or a comma ("Miami, FL") */
    function stateIn(s){var m=/\b\d{5}(?:-\d{4})?\s+([A-Z]{2})\b/.exec(s)||/,\s*([A-Z]{2})\b(?!\s*\d)/.exec(s)||/^\s*([A-Z]{2})\s*$/.exec(s);return m&&STATES[m[1]]?m[1]:"";}
    function person(s,relHint){
      s=String(s||"");
      var ds=findDates(s),dob=ds.length?ds[0].v:"";
      var rest=s;for(var i=ds.length-1;i>=0;i--)rest=rest.slice(0,ds[i].start)+" "+rest.slice(ds[i].end);
      var before=ds.length?s.slice(0,ds[0].start):rest,st=stateIn(s);
      if(st)rest=rest.replace(new RegExp("\\b"+st+"\\b"),"  ");
      var after=ds.length?s.slice(ds[0].end).replace(/[^A-Za-z\s]/g," ").replace(/\b(employee\s*\+\s*\w+|[A-Z]{2}|m|f|male|female)\b/g," ").trim():"",shortAfter=after&&after.split(/\s+/).length<=2;
      var rel=relHint||relOf(before)||(ds.length&&before.trim()?(shortAfter?relOf(after):""):relOf(rest)),g=genderOf(rest.replace(/\b(m|f)\b(?=\s*\.)/gi,""));
      var age="";if(!dob){var am=/\b(\d{1,3})\b/.exec(rest.replace(/\b\d{5}(-\d{4})?\b/g," "));if(am&&+am[1]<=110)age=am[1];}
      var name=cleanName((ds.length?before:rest).replace(/\b\d+\b/g," ").replace(/\b(f|m)\b/gi," "));
      return {name:name,dob:dob,gender:g,age:age,rel:rel,state:st};
    }
    function label(p,isEmp){
      var who=p.name||(p.rel==="spouse"?"Spouse":p.rel==="child"?"Child"+(p.gender?" "+(p.gender==="Female"?"Girl":"Boy"):""):(p.gender||(isEmp?"Employee":"Dependent")));
      if(p.dob)return who+" ("+p.dob+")";
      if(p.age)return (p.name||p.rel?who+" "+p.age:(p.gender||who)+" "+p.age);
      return who;
    }
    function group(people,tierFam){
      var out=[],cur=null;
      people.forEach(function(p){
        if(!p)return;
        if(p.pre){cur=null;out.push({pre:p.pre,type:p.type,state:p.state,persons:p.persons||[]});return;}
        if(!p.name&&!p.dob&&!p.age&&!p.gender)return;
        if((p.rel==="spouse"||p.rel==="child")&&cur){cur.deps.push(p);return;}
        cur={emp:p,deps:[],fam:!!p.fam};out.push(cur);
      });
      return out.map(function(g){
        if(g.pre)return {text:g.pre+(g.state&&STATES[g.state]?" - "+STATES[g.state]:""),type:g.type||"Family",people:g.persons||[],state:g.state||""};
        var t=[label(g.emp,true)].concat(g.deps.map(function(d){return label(d,false);}));
        var st=g.emp.state||(g.deps.filter(function(d){return d.state;})[0]||{}).state||"";
        g.emp.rel="employee";
        return {text:t.join(" + ")+(st&&STATES[st]?" - "+STATES[st]:""),type:(g.deps.length||g.fam)?"Family":"EO",people:[g.emp].concat(g.deps),state:st};
      });
    }
    /* lines of loose text (OCR / PDF / pasted) */
    var HEAD=/\b(name|dob|birth|relationship|relation|gender|sex|tier|coverage|census)\b/i;
    function normPart(x){
      var ds=findDates(x),dob=ds.length?ds[0].v:"",t=String(x);
      for(var i=ds.length-1;i>=0;i--)t=t.slice(0,ds[i].start)+" "+t.slice(ds[i].end);
      t=t.replace(/[()\[\]]/g," ").replace(/\s+/g," ").trim().replace(/[,;:\-]+$/,"").trim();
      if(t&&(t===t.toUpperCase()||t===t.toLowerCase())&&/[a-z]{2}/i.test(t))t=title(t);
      t=t.replace(/^./,function(c){return c.toUpperCase();});
      return (t||"Dependent")+(dob?" ("+dob+")":"");
    }
    function fromLines(lines){
      var people=[];
      lines.forEach(function(raw){
        var l=String(raw||"").replace(/[|_]+/g," ").replace(/[\u2122\u2014\u2013=~«»]+/g," ").replace(/\s+/g," ").trim();
        if(!l||l.length<2)return;
        if(HEAD.test(l)&&!findDates(l).length&&!/\b\d{1,3}\b/.test(l))return;   /* a header row */
        if(/total monthly premium|employer contribution|ancillar|ppo dental|ppo vision|^rates?$|^network|^type of plan|^coverage$|^referral|^employee\s*#?\s*ees?$/i.test(l))return;
        if(!/[A-Za-z]/.test(l))return;
        var fam=false,tier="";
        /* a coverage column read into the line: "Employee + Spouse", "EE+CH", "Family", "ES" */
        l=l.replace(/\b(employee|ee)\s*\+\s*(spouse|sp|child(ren)?|ch|family|dependents?|deps?)\b/ig,function(){fam=true;tier="Family";return " ";});
      l=l.replace(/\b(employee|ee)\s+only\b/ig,function(){if(!tier)tier="EO";return " ";});
        var tm=/\s(EO|EE|ES|EC|EF|EE\s*only|employee\s*only|single|family|fam\w*|far|fa|e)\s*$/i.exec(l);
        if(tm&&findDates(l.slice(0,tm.index)).length+(/\d/.test(l.slice(0,tm.index))?1:0)){if(/^(es|ec|ef|fam|far|fa)/i.test(tm[1])){fam=true;tier="Family";}else tier="EO";l=l.slice(0,tm.index).trim();}
        if(/\+/.test(l)){
          var parts=l.split(/\s*\+\s*/).filter(function(x){return x.trim();});
          var txt=parts.map(function(x,i){return i===0?label(person(x),true):normPart(x);});
          var ps=[];parts.forEach(function(x,i){
          var kc=/^\s*(\d{1,2}|one|two|three|four|five|six)\s*(kids?|children|child|dependents?|deps?)\s*$/i.exec(x);
          if(i>0&&kc){var n={one:1,two:2,three:3,four:4,five:5,six:6}[kc[1].toLowerCase()]||+kc[1];for(var k=0;k<Math.min(n,12);k++)ps.push({name:"",dob:"",gender:"",age:"",rel:"child",state:""});return;}
          if(i>0&&/expect|pregnan|newborn|due (in|soon)|on the way/i.test(x))return;
          var q=person(x);
          if(i===0)q.rel="employee";
          else if(REL_SP.test(x))q.rel="spouse";
          else if(REL_CH.test(x))q.rel="child";
          else{var yrs=q.dob?Math.floor((Date.now()-Date.parse(q.dob.replace(/(\d{2})\/(\d{2})\/(\d{4})/,"$3-$1-$2")))/31557600000):(q.age?+q.age:NaN);q.rel=isFinite(yrs)&&yrs>=18?"spouse":"child";}
          if(i>0&&/^(kids?|child(ren)?)$/i.test(q.name))q.name="";
          if(/^(girl|daughter)$/i.test(q.name)){q.gender="Female";q.name="";}else if(/^(boy|son)$/i.test(q.name)){q.gender="Male";q.name="";}
          if(q.name||q.dob||q.age||q.gender||q.rel==="spouse"||q.rel==="child")ps.push(q);});
        people.push({pre:txt.join(" + "),type:tier||"Family",state:stateIn(l),persons:ps});return;
        }
        var p=person(l);
        if(!p.dob&&!p.age&&!p.gender&&!p.name)return;
        if(fam)p.fam=true;
        people.push(p);
      });
      return group(people);
    }
    /* spreadsheet rows (array of arrays) */
    var COLS={
      first:/^\s*(first|first\s*name|fname|given)/i,
      last:/^\s*(last|last\s*name|lname|surname|family\s*name)/i,
      name:/(^|\s)(name|full\s*name|member\s*name|employee\s*name|employee|insured|participant)\s*$/i,
      dob:/(dob|d\.o\.b|birth|bday|b-day)/i,
      rel:/(relation|relationship|^rel\b|member\s*type|dependent\s*type|^type$|person\s*type|role)/i,
      gender:/(gender|^sex$)/i,
      age:/^\s*age\s*$/i,
      tier:/(tier|coverage|cov\.?\s*level|election|^plan\s*type|^level$|#\s*ee)/i,
      state:/^\s*(state|st|state\s*code|work\s*state|resident\s*state)\s*$/i
    };
    /* no header row: decide what each column is from its values */
    function infer(rows){
      var n=0;rows.forEach(function(r){n=Math.max(n,r.length);});if(rows.length<2||n<2)return null;
      var T={
        rel:function(v){return /^(employee|spouse|child|dependent|ee|sp|ch|dep|son|daughter|wife|husband|self|subscriber|member)$/i.test(v);},
        dob:function(v,raw){return raw instanceof Date||(typeof raw!=="number"&&findDates(v).length>0&&v.length<=20);},
        gender:function(v){return /^(m|f|male|female)$/i.test(v);},
        state:function(v){return !!stateOf(v)&&v.length<=14;},
        zip:function(v){return /^\d{5}(-\d{4})?$/.test(v);},
        age:function(v){return /^\d{1,3}$/.test(v)&&+v<=110;},
        tier:function(v){return /^(ee|eo|es|ec|ef|ee\s*only|employee\s*only|employee\s*\+\s*\w+|family|single)$/i.test(v);},
        name:function(v){return /^[A-Za-zÀ-ÿ'’.\-]+(,?\s+[A-Za-zÀ-ÿ'’.\-]+){1,3}$/.test(v)&&!REL_SP.test(v)&&!REL_CH.test(v)&&!/\b(not|known|only|employee|starts|joins|is|to|the|and|yet|placeholder)\b/i.test(v);}
      };
      var order=["rel","dob","gender","state","zip","age","tier","name"],map={__guess:1},used={};
      order.forEach(function(k){
        var best=-1,bs=0;
        for(var j=0;j<n;j++){if(used[j])continue;var tot=0,hit=0;
          rows.forEach(function(r){var raw=r[j],v=String(raw==null?"":raw).trim();if(!v)return;tot++;if(T[k](v,raw))hit++;});
          var sc=tot?hit/tot:0;if(tot>=Math.max(1,Math.floor(rows.length*0.2))&&sc>=0.7&&sc>bs){bs=sc;best=j;}}
        if(best>=0){map[k]=best;used[best]=1;}
      });
      if(map.dob==null&&map.age==null)return null;
      if(map.rel==null&&map.name==null&&map.gender==null)return null;
      return map;
    }
    function fromRows(rows){
      rows=(rows||[]).filter(function(r){return r&&r.some(function(c){return c!=null&&String(c).trim()!=="";});});
      if(!rows.length)return [];
      var hi=-1,map=null;
      for(var i=0;i<Math.min(rows.length,20)&&hi<0;i++){
        var m={},hits=0;
        rows[i].forEach(function(c,j){var s=String(c==null?"":c).trim();if(!s||s.length>40)return;
          Object.keys(COLS).forEach(function(k){if(m[k]==null&&COLS[k].test(s)&&!(k==="name"&&(COLS.first.test(s)||COLS.last.test(s)))&&!(k==="tier"&&COLS.dob.test(s))){m[k]=j;hits++;}});});
        if(hits-(m.state!=null?1:0)>=2&&(m.name!=null||m.first!=null||m.last!=null||m.dob!=null||m.gender!=null||m.age!=null)){hi=i;map=m;}
      }
      if(hi<0){map=infer(rows);if(map)hi=-1;}
      if(!map)return fromLines(rows.map(function(r){return r.map(function(c){return c instanceof Date?dobOf(c):(typeof c==="number"&&c>3000&&c<80000?excelDate(c):c);}).filter(function(c){return c!=null&&String(c).trim()!=="";}).join(" ");}));
      var people=[];
      rows.slice(hi+1).forEach(function(r){
        if(map.__guess&&r.every(function(c){return !findDates(String(c==null?"":c)).length&&!(c instanceof Date);})&&r.some(function(c){return /^(relationship|dob|date|gender|age|zip|state)/i.test(String(c||"").trim());}))return;
        function g(k){return map[k]==null?"":r[map[k]];}
        var name=map.first!=null||map.last!=null?[g("first"),g("last")].filter(function(x){return x!=null&&String(x).trim();}).join(" "):g("name");
        var p={name:cleanName(name),dob:dobOf(g("dob")),gender:genderOf(g("gender")),age:"",rel:relOf(g("rel")),state:stateOf(g("state"))};
        var a=g("age");if(!p.dob&&a!==""&&!isNaN(+a))p.age=String(Math.round(+a));
        var t=String(g("tier")||"").trim();
        if(t&&!/^(ee|eo|employee(\s*only)?|single|individual|emp|ee\s*only)$/i.test(t)&&/(fam|es|ec|ef|sp|ch|\+|spouse|child|dep)/i.test(t))p.fam=true;
        if(!p.rel&&map.rel==null&&map.name!=null&&REL_SP.test(String(name)))p.rel="spouse";
        if(!p.name&&!p.dob&&!p.age&&!p.gender)return;
        if(/^\s*total/i.test(String(name)))return;
        people.push(p);
      });
      return group(people);
    }
    return {fromLines:fromLines,fromRows:fromRows,findDates:findDates,dobOf:dobOf,person:person};
  })();
  /* ---------- reading an uploaded census (photo, screenshot, PDF, Excel, CSV) ---------- */
  var LIBS={
    xlsx:"https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
    pdf:"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
    pdfw:"https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
    ocr:"https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"
  };
  if(window.__vcqLibs)for(var k in window.__vcqLibs)LIBS[k]=window.__vcqLibs[k];
  var loaded={};
  function lib(url,glob){
    if(window[glob])return Promise.resolve(window[glob]);
    if(loaded[url])return loaded[url];
    loaded[url]=new Promise(function(res,rej){var s=document.createElement("script");s.src=url;s.onload=function(){window[glob]?res(window[glob]):rej(new Error("load"));};s.onerror=function(){loaded[url]=null;rej(new Error("Couldn't load the file reader. Check your connection and try again."));};document.head.appendChild(s);});
    return loaded[url];
  }
  function readBuf(f){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(r.result);};r.onerror=function(){rej(new Error("Couldn't open that file."));};r.readAsArrayBuffer(f);});}
  function readText(f){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(String(r.result||""));};r.onerror=function(){rej(new Error("Couldn't open that file."));};r.readAsText(f);});}
  function csvRows(t){
    var rows=[],row=[],cur="",q=false,sep=(t.split("\n")[0].split("\t").length>t.split("\n")[0].split(",").length)?"\t":",";
    for(var i=0;i<t.length;i++){var c=t[i];
      if(q){if(c==='"'){if(t[i+1]==='"'){cur+='"';i++;}else q=false;}else cur+=c;continue;}
      if(c==='"')q=true;else if(c===sep){row.push(cur);cur="";}else if(c==="\n"){row.push(cur.replace(/\r$/,""));rows.push(row);row=[];cur="";}else cur+=c;}
    row.push(cur.replace(/\r$/,""));rows.push(row);return rows;
  }
  var ocrWorker=null;
  function ocr(src,say){
    return lib(LIBS.ocr,"Tesseract").then(function(T){
      if(!ocrWorker)ocrWorker=T.createWorker("eng",1,Object.assign({logger:function(m){if(m&&m.status==="recognizing text")say("Reading the image… "+Math.round((m.progress||0)*100)+"%");else if(m&&/loading/.test(m.status||""))say("Getting the reader ready…");}},window.__vcqOcrOpts||{})).then(function(w){return w.setParameters({tessedit_pageseg_mode:"6",preserve_interword_spaces:"1"}).then(function(){return w;});});
      return ocrWorker.then(function(w){return w.recognize(src);}).then(function(r){return String(r.data&&r.data.text||"");});
    });
  }
  /* small screenshots read better at 2x */
  function upscale(file){
    return new Promise(function(res){
      var u=URL.createObjectURL(file),im=new Image();
      im.onload=function(){var k=im.naturalWidth<1400?2:1,c=document.createElement("canvas");c.width=im.naturalWidth*k;c.height=im.naturalHeight*k;var x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.imageSmoothingQuality="high";x.drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);res(c);};
      im.onerror=function(){URL.revokeObjectURL(u);res(file);};im.src=u;});
  }
  function readFile(f,say){
    var n=String(f.name||"").toLowerCase(),t=String(f.type||"");
    if(/\.(csv|tsv|txt)$/.test(n)||/^text\//.test(t)){say("Reading "+f.name+"…");return readText(f).then(function(s){
      if(/\.txt$/.test(n)&&!/[,\t]/.test(s))return VCP.fromLines(s.split(/\r?\n/));
      return VCP.fromRows(csvRows(s));});}
    if(/\.(xlsx|xlsm|xls|ods)$/.test(n)||/spreadsheet|excel/.test(t)){say("Reading "+f.name+"…");return Promise.all([lib(LIBS.xlsx,"XLSX"),readBuf(f)]).then(function(a){
      var X=a[0],wb=X.read(a[1],{type:"array",cellDates:false}),best=[];
      wb.SheetNames.forEach(function(sn){var ws=wb.Sheets[sn];if(!ws)return;var r=VCP.fromRows(X.utils.sheet_to_json(ws,{header:1,raw:true,defval:""}));if(r.length>best.length)best=r;});
      return best;});}
    if(/\.pdf$/.test(n)||t==="application/pdf"){say("Reading "+f.name+"…");return Promise.all([lib(LIBS.pdf,"pdfjsLib"),readBuf(f)]).then(function(a){
      var P=a[0];P.GlobalWorkerOptions.workerSrc=LIBS.pdfw;
      return P.getDocument({data:a[1]}).promise.then(function(doc){
        var pages=[];for(var i=1;i<=Math.min(doc.numPages,10);i++)pages.push(i);
        var lines=[];
        return pages.reduce(function(pr,i){return pr.then(function(){return doc.getPage(i).then(function(pg){return pg.getTextContent().then(function(tc){
          var by={};tc.items.forEach(function(it){if(!it.str||!it.str.trim())return;var y=Math.round(it.transform[5]/3)*3;(by[y]=by[y]||[]).push(it);});
          Object.keys(by).map(Number).sort(function(a,b){return b-a;}).forEach(function(y){lines.push(by[y].sort(function(a,b){return a.transform[4]-b.transform[4];}).map(function(it){return it.str;}).join("  "));});
        });});});},Promise.resolve()).then(function(){
          if(lines.join("").replace(/\s/g,"").length>20)return VCP.fromLines(lines);
          /* a scanned PDF: no text inside, so read the page images */
          var txt=[];
          return pages.slice(0,4).reduce(function(pr,i){return pr.then(function(){return doc.getPage(i).then(function(pg){var vp=pg.getViewport({scale:2.2}),c=document.createElement("canvas");c.width=vp.width;c.height=vp.height;
            return pg.render({canvasContext:c.getContext("2d"),viewport:vp}).promise.then(function(){return ocr(c,say);}).then(function(s){txt.push(s);});});});},Promise.resolve()).then(function(){return VCP.fromLines(txt.join("\n").split(/\n/));});
        });
      });});}
    if(/^image\//.test(t)||/\.(png|jpe?g|webp|gif|bmp|heic|heif)$/.test(n)){
      if(/hei[cf]/.test(t+n)&&!/safari/i.test(navigator.userAgent.replace(/chrome|chromium|crios/ig,"")))return Promise.reject(new Error("iPhone HEIC photos can't be read in this browser. Take a screenshot of it, or export it as JPG, and upload that."));
      say("Reading the image…");return upscale(f).then(function(src){return ocr(src,say);}).then(function(s){return VCP.fromLines(s.split(/\r?\n/));});}
    if(/\.docx?$/.test(n))return Promise.reject(new Error("Word files aren't supported. Save it as PDF, or take a screenshot, and upload that."));
    return Promise.reject(new Error("That file type isn't supported. Use a photo, screenshot, PDF, Excel or CSV."));
  }


  function fromText(t){
    t=String(t||"");if(!t.trim())return [];
    if(/\t/.test(t))return VCP.fromRows(csvRows(t));
    return VCP.fromLines(t.split(/\r?\n/));
  }
  window.VSCensus={read:readFile,fromText:fromText,fromRows:VCP.fromRows,fromLines:VCP.fromLines,findDates:VCP.findDates};
})();
