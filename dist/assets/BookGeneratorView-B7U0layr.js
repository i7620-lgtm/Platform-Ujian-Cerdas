var oe=Object.defineProperty,le=Object.defineProperties;var de=Object.getOwnPropertyDescriptors;var ee=Object.getOwnPropertySymbols;var pe=Object.prototype.hasOwnProperty,ce=Object.prototype.propertyIsEnumerable;var te=(e,a,s)=>a in e?oe(e,a,{enumerable:!0,configurable:!0,writable:!0,value:s}):e[a]=s,G=(e,a)=>{for(var s in a||(a={}))pe.call(a,s)&&te(e,s,a[s]);if(ee)for(var s of ee(a))ce.call(a,s)&&te(e,s,a[s]);return e},J=(e,a)=>le(e,de(a));var ae=(e,a,s)=>new Promise((i,m)=>{var c=b=>{try{x(s.next(b))}catch(k){m(k)}},p=b=>{try{x(s.throw(b))}catch(k){m(k)}},x=b=>b.done?i(b.value):Promise.resolve(b.value).then(c,p);x((s=s.apply(e,a)).next())});import{x as A,C as t,aW as ge}from"./vendor-react-core-C0a3w0ms.js";import{g as X,j as V,v as ne,k as me,bl as xe,a as be,I as he,z as ue,a9 as ie,bc as fe,ay as ye}from"./index-BuISSGhm.js";import{M as re}from"./TeacherDashboard-BWph2N8b.js";import"./vendor-state-BkdiDyJR.js";import"./vendor-jspdf-BKTg4d_7.js";import"./vendor-supabase-CE-RBHCd.js";import"./vendor-math-markdown-BQTrHXPG.js";import"./vendor-charts-C1SU5eyc.js";import"./vendor-xlsx-DBOTn8CS.js";const ke=e=>{var U;if(!e)return{id:String(Math.random()),questionText:"",questionType:"MULTIPLE_CHOICE"};const a=e.questionText||e.question_text||"",s=e.questionType||e.question_type||"MULTIPLE_CHOICE";let i=String(s).toUpperCase().trim();i==="MULTIPLE-CHOICE"&&(i="MULTIPLE_CHOICE"),i==="COMPLEX-MULTIPLE-CHOICE"&&(i="COMPLEX_MULTIPLE_CHOICE"),i==="TRUE-FALSE"&&(i="TRUE_FALSE"),i==="FILL-IN-THE-BLANK"&&(i="FILL_IN_THE_BLANK");const m=e.correctAnswer||e.correct_answer||"",c=e.options||e.choices||[],p=e.optionImages||e.option_images||[],x=e.optionCharts||e.option_charts||[],b=X(e.imageUrl||e.image_url)||"",k=V(e.audioUrl||e.audio_url)||"",j=e.category||"",E=e.level||"",I=typeof e.scoreWeight=="number"?e.scoreWeight:typeof e.score_weight=="number"?e.score_weight:1,L=e.kisiKisi||e.kisi_kisi||"";let h=e.matchingPairs||e.matching_pairs||[];h=h.map(d=>({left:d.left||"",right:d.right||"",leftChart:d.leftChart||d.left_chart,rightChart:d.rightChart||d.right_chart}));let N=e.trueFalseRows||e.true_false_rows||[];N=N.map(d=>({text:d.text||"",answer:d.answer===!0||d.answer==="true"||d.answer==="Benar"||d.answer==="BENAR",chartData:d.chartData||d.chart_data}));const $=(U=e.maxMediaPlays)!=null?U:e.max_media_plays,M=typeof $=="number"&&Number.isFinite($)&&$>0?Math.floor($):void 0;return{id:String(e.id||Math.random()),questionText:a,questionType:i,options:c,correctAnswer:m,imageUrl:b,audioUrl:k,listeningScript:e.listeningScript||e.listening_script,videoUrl:me(e.videoUrl||e.video_url),maxMediaPlays:M,optionImages:p,chartData:e.chartData||e.chart_data,optionCharts:x,correctAnswerChart:e.correctAnswerChart||e.correct_answer_chart,scene3d:ne(e.scene3d||e.scene_3d),visualStimulusType:e.visualStimulusType||e.visual_stimulus_type,category:j,level:E,scoreWeight:I,kisiKisi:L,matchingPairs:h,trueFalseRows:N}},we=e=>{if(!e)return!1;let a=0;const s=e.questionText||e.question_text||"";if(s.length>250&&(a+=3),(e.imageUrl||e.image_url)&&(a+=3),(e.scene3d||e.scene_3d)&&(a+=3),(e.chartData||e.chart_data)&&(a+=3),/<svg\b/i.test(s)&&(a+=3),e.options&&(a+=e.options.length*.5,e.optionImages&&e.optionImages.some(i=>!!i)&&(a+=e.options.length*2)),e.questionType==="TRUE_FALSE"||e.questionType==="TRUE-FALSE"){const i=e.trueFalseRows||e.true_false_rows||[];a+=i.length*2.5}if(e.questionType==="MATCHING"){const i=e.matchingPairs||e.matching_pairs||[];a+=i.length*2.5}return a>7},ve=e=>{const a=String(e.questionType||e.question_type||"").toUpperCase().trim(),s=e.options||e.choices||[],i=(e.correctAnswer||e.correct_answer||"").trim();if(a==="MULTIPLE_CHOICE"){const m=parseInt(i,10);if(!isNaN(m)&&s&&m>=0&&m<s.length)return String.fromCharCode(65+m);if(s&&s.length>0){const p=s.findIndex(x=>x&&x.trim()===i);if(p!==-1)return String.fromCharCode(65+p)}const c=i.toUpperCase();return c.length===1&&c>="A"&&c<="Z"?c:i.replace(/<[^>]*>/g,"").trim()||"-"}if(a==="COMPLEX_MULTIPLE_CHOICE"||a==="COMPLEX-MULTIPLE-CHOICE"){let m=[];if(i.startsWith("[")&&i.endsWith("]"))try{const p=JSON.parse(i);Array.isArray(p)?m=p.map(x=>String(x).trim()):m=[i]}catch(p){m=[i]}else m=i?i.split(/,\s*/):[];const c=[];return m.forEach(p=>{const x=p.trim(),b=parseInt(x,10);if(!isNaN(b)&&s&&b>=0&&b<s.length){c.push(String.fromCharCode(65+b));return}if(s&&s.length>0){const j=s.findIndex(E=>E&&E.trim()===x);if(j!==-1){c.push(String.fromCharCode(65+j));return}}const k=x.toUpperCase();if(k.length===1&&k>="A"&&k<="Z"){c.push(k);return}x&&c.push(x.replace(/<[^>]*>/g,"").trim())}),c.length>0?Array.from(new Set(c)).sort().join(", "):i.replace(/<[^>]*>/g,"").trim()||"-"}if(a==="TRUE_FALSE"||a==="TRUE-FALSE"){const m=e.trueFalseRows||e.true_false_rows||[],c=e.categoryLabels&&e.categoryLabels[0]||"Benar",p=e.categoryLabels&&e.categoryLabels[1]||"Salah",x=c.charAt(0).toUpperCase(),b=p.charAt(0).toUpperCase(),k=m.map(j=>j.answer===!0||String(j.answer).toLowerCase().trim()==="true"||String(j.answer).trim()==="1"||String(j.answer).toLowerCase().trim()===c.toLowerCase()||String(j.answer).trim()==="Benar"||String(j.answer).trim()==="BENAR"?x:b);return k.length>0?k.join(", "):"-"}return a==="MATCHING"?(e.matchingPairs||e.matching_pairs||[]).map(p=>{const x=(p.left||"").replace(/<[^>]*>/g,"").trim(),b=(p.right||"").replace(/<[^>]*>/g,"").trim();return`${x} ➔ ${b}`}).join(", ")||"-":i.replace(/<[^>]*>/g,"").trim()||"-"},y=e=>String(e!=null?e:"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"),W=e=>JSON.stringify(e).replace(/</g,"\\u003c").replace(/>/g,"\\u003e").replace(/&/g,"\\u0026").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029"),je=(e=new Date)=>{const a=e.getFullYear();return e.getMonth()>=6?`${a} / ${a+1}`:`${a-1} / ${a}`},Se=new Set(["bar","line","pie","doughnut","radar","polarArea","bubble","scatter"]),Ae=({selectedExams:e,bookTitle:a,bookSubtitle:s,fontSize:i,lineSpacing:m,paperMargin:c,keepTogether:p,styleTags:x})=>{let b=0,k="";const j=(n,f)=>{var w;let l=f||"";if(/\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]/i.test(l)&&(l=l.replace(/(?:<p>)?\s*\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]\s*(?:<\/p>)?/gi,'<span class="chart-placeholder" data-chart="true"></span>')),n){b++;const r="pdf-chart-"+b,v=n;if(v.type==="venn"||v.type==="relation"||v.type==="cartesian"){const T="<div class='chart-wrapper font-sans text-xs bg-slate-50 p-4 border rounded' style='text-align: center; margin: 15px 0;'>[Diagram Matematika/Fisika: "+y(v.title||v.type.toUpperCase())+"]</div>";l=l.includes("chart-placeholder")?l.replace(/<span[^>]*class="[^"]*chart-placeholder[^"]*"[^>]*>.*?<\/span>/g,T):l+T}else{const T="<div class='chart-wrapper' style='height: 280px; width: 100%; max-width: 550px; margin: 15px auto;'><canvas id='"+r+"'></canvas></div>";l.includes("chart-placeholder")?l=l.replace(/<span[^>]*class="[^"]*chart-placeholder[^"]*"[^>]*>.*?<\/span>/g,T):l.includes('data-chart="true"')||l.includes("data-chart='true'")?l=l.replace(/<[^>]+data-chart=['"]true['"][^>]*>.*?<\/[a-zA-Z0-9]+>/g,T):l=l+T;const o=Se.has(String(v.type||""))?String(v.type):"bar",K=W(v.labels||[]),O=W(((w=v.datasets)==null?void 0:w.map(H=>({label:H.label,data:H.data,backgroundColor:H.backgroundColor||"#0088FE",borderColor:H.borderColor||"#0088FE",borderWidth:1})))||[]);k+="try { new Chart(document.getElementById("+W(r)+"), { type: "+W(o)+", data: { labels: "+K+", datasets: "+O+` }, options: { responsive: true, maintainAspectRatio: false, animation: false } }); } catch(e) { console.error(e); }
`}}return l.replace(/<span[^>]*class="[^"]*chart-placeholder[^"]*"[^>]*>.*?<\/span>/g,"")},E=n=>!n||n.length<=1?!1:n.every(f=>f?f.replace(/<[^>]*>/g,"").trim().length<=32:!0),I=n=>{if(!n)return!1;const f=(n.questionType||n.type||"").toString().trim().toUpperCase();return f==="INFO"||f==="KETERANGAN"||f==="INFORMASI"},L=n=>{if(!n)return"";const f=be(n,{forPrint:!0});return he(f)};let h="";e.forEach((n,f)=>{var w,r,v,T;const l=n.questions.filter(o=>!I(o)).length;h+='<div class="page-container-flow">',h+=`
            <div class="printable-item exam-header" style="page-break-after: avoid; break-after: avoid; margin-top: 6px; margin-bottom: 14px;">
                <div style="display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 12px;">
                    <div>
                        <p style="font-size: 8.5pt; font-weight: bold; text-transform: uppercase; color: #475569; letter-spacing: 0.1em; margin: 0 0 2px 0;">
                            MODUL ${f+1} &bull; ${y(n.authorSchool||"UJIAN SEKOLAH / ASESMEN")}
                        </p>
                        <h2 style="margin: 0; font-size: 13pt; font-weight: 900; text-transform: uppercase; color: #000;">
                            ${(w=n.config)!=null&&w.examType?`${y(n.config.examType)} - `:""}${y(((r=n.config)==null?void 0:r.subject)||"Mata Pelajaran")}
                        </h2>
                    </div>
                    <div style="text-align: right; font-size: 8.5pt; color: #334155; line-height: 1.35;">
                        <div><span style="font-weight: bold;">Kelas:</span> ${y(((v=n.config)==null?void 0:v.classLevel)||"-")} &bull; <span style="font-weight: bold;">Waktu:</span> ${(T=n.config)!=null&&T.timeLimit?`${y(n.config.timeLimit)} Menit`:"-"}</div>
                        <div><span style="font-weight: bold;">Jumlah Soal:</span> ${l} Butir (${y(n.code)})</div>
                    </div>
                </div>
            </div>
        `,n.questions.forEach((o,K)=>{var B,Q,Z;const O=I(o),H=n.questions.slice(0,K).filter(g=>!I(g)).length+1;let u=L(o.questionText||"");if(u=j(o.chartData,u),o.scene3d){const g=ne(o.scene3d);g&&(u+=`<div style="margin: 8px auto; text-align: center;">${xe(g)}</div>`)}const S=i==="small"?"10pt":i==="large"?"12pt":"11pt",z=m==="tight"?"1.35":m==="relaxed"?"1.75":"1.5",C=i==="small"?"9.5pt":i==="large"?"11.5pt":"10.5pt";if(O){h+=`
            <div class="printable-item info-part avoid-break" style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-left: 4px solid #2563eb; border-radius: 6px; padding: 10px 14px; margin-bottom: 14px;">
                <div class="html-content" style="font-size: ${S}; line-height: ${z}; color: #0f172a; text-align: justify;">
                    ${u}
                </div>
                ${(()=>{const g=X(o.imageUrl);return g?`
                    <div style="margin-top: 8px; margin-bottom: 8px; max-width: 80%;">
                        <img src="${y(g)}" style="max-height: 180px; object-fit: contain; display: block; border-radius: 4px; border: 1px solid #cbd5e1;" referrerPolicy="no-referrer" />
                    </div>
                `:""})()}
                ${(()=>{const g=V(o.audioUrl);return g?`
                    <div style="margin-top: 6px; font-size: 8.5pt; color: #475569;">
                        <strong>[Audio Stimulus]:</strong> ${y(g)}
                    </div>
                `:""})()}
            </div>
        `;return}const P=p==="always"||p==="auto"&&!we(o);if(h+=`
            <div class="printable-item question-part${P?" avoid-break":""}" style="margin-bottom: 14px;">
                <div class="question-container bg-white text-black">
                    <div style="display: flex; gap: 8px; align-items: flex-start;">
                        <span style="font-weight: bold; font-size: ${S}; min-width: 22px; text-align: right; flex-shrink: 0; color: #000; margin-top: 1px; line-height: ${z}; select-none;">${H}.</span>
                        <div style="flex: 1; font-size: ${S}; line-height: ${z}; color: #0f172a;">
                            <div class="html-content" style="text-align: justify; margin-bottom: 4px;">${u}</div>
                            
                            ${(()=>{const g=X(o.imageUrl);return g?`
                                <div style="margin-top: 8px; margin-bottom: 8px; max-width: 80%;">
                                    <img src="${y(g)}" style="max-height: 180px; object-fit: contain; display: block; border-radius: 4px; border: 1px solid #cbd5e1;" referrerPolicy="no-referrer" />
                                </div>
                            `:""})()}

                            ${(()=>{const g=V(o.audioUrl);return g?`
                                <div style="margin-top: 6px; font-size: 8.5pt; color: #475569;">
                                    <strong>[Audio]:</strong> ${y(g)}
                                </div>
                            `:""})()}
                        </div>
                    </div>
                </div>
      `,o.questionType==="MULTIPLE_CHOICE"||o.questionType==="COMPLEX_MULTIPLE_CHOICE"){const g=o.questionType==="COMPLEX_MULTIPLE_CHOICE",_=E(o.options)?"display: grid; grid-template-columns: 1fr 1fr; column-gap: 20px; row-gap: 5px; margin-top: 6px; padding-left: 30px; margin-bottom: 12px;":"display: flex; flex-direction: column; gap: 5px; margin-top: 6px; padding-left: 30px; margin-bottom: 12px;";h+=`<div class="printable-item options-wrapper" style="${_}">`,(B=o.options)==null||B.forEach((R,F)=>{let Y=L(R||"");o.optionCharts&&o.optionCharts[F]&&(Y=j(o.optionCharts[F],Y));const se=g?`<span style="font-weight: bold; border: 1.5px solid #000; border-radius: 3px; min-width: 20px; height: 18px; display: inline-flex; align-items: center; justify-content: center; font-size: 8.5pt; background: #fff; margin-top: 1px; flex-shrink: 0; box-sizing: border-box;">${String.fromCharCode(65+F)}</span>`:`<span style="font-weight: bold; color: #000; flex-shrink: 0; min-width: 16px;">${String.fromCharCode(65+F)}.</span>`;h+=`
                <div class="printable-item option-item avoid-break" style="display: flex; gap: 8px; align-items: baseline; font-size: ${C}; line-height: 1.45;">
                    ${se}
                    <div class="html-content option-content" style="flex: 1; word-wrap: break-word; overflow-wrap: break-word; color: #000;">
                        ${Y}
                        ${(()=>{const q=o.optionImages&&X(o.optionImages[F]);return q?`
                            <div style="margin-top: 4px; border: 1px solid #cbd5e1; border-radius: 4px; padding: 2px; display: inline-block; background-color: white;">
                                <img src="${y(q)}" style="max-height: 75px; object-fit: contain;" referrerPolicy="no-referrer" />
                            </div>
                        `:""})()}
                    </div>
                </div>
          `}),h+="</div>"}else if(o.questionType==="TRUE_FALSE"){const g=o.categoryLabels&&o.categoryLabels[0]||"Benar",D=o.categoryLabels&&o.categoryLabels[1]||"Salah";h+=`
            <div class="printable-item tf-part avoid-break" style="margin-top: 6px; margin-left: 30px; margin-bottom: 14px; width: calc(100% - 30px);">
                <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000; font-size: 9.5pt;">
                    <thead>
                        <tr style="background-color: #f1f5f9;">
                            <th style="border: 1px solid #000; padding: 6px 10px; text-align: left; font-weight: bold;">Pernyataan</th>
                            <th style="border: 1px solid #000; padding: 6px 8px; width: 80px; text-align: center; font-weight: bold;">${y(g)}</th>
                            <th style="border: 1px solid #000; padding: 6px 8px; width: 80px; text-align: center; font-weight: bold;">${y(D)}</th>
                        </tr>
                    </thead>
                    <tbody>
        `,(Q=o.trueFalseRows)==null||Q.forEach(_=>{let R=L(_.text||"");_.chartData&&(R=j(_.chartData,R)),h+=`
            <tr style="border-bottom: 1px solid #000;">
                <td class="html-content" style="border: 1px solid #000; padding: 6px 10px; font-weight: 500;">${R}</td>
                <td style="border: 1px solid #000; padding: 6px; text-align: center;">
                    <div style="width: 15px; height: 15px; border: 1.5px solid #000; border-radius: 50%; margin: 0 auto;"></div>
                </td>
                <td style="border: 1px solid #000; padding: 6px; text-align: center;">
                    <div style="width: 15px; height: 15px; border: 1.5px solid #000; border-radius: 50%; margin: 0 auto;"></div>
                </td>
            </tr>
          `}),h+=`
                    </tbody>
                </table>
            </div>
        `}else o.questionType==="MATCHING"?(h+=`
            <div class="printable-item match-part avoid-break" style="margin-top: 6px; margin-left: 30px; margin-bottom: 14px; width: calc(100% - 30px);">
                <table style="width: 100%; border-collapse: collapse; border: 1.5px solid #000; font-size: 9.5pt;">
                    <thead>
                        <tr style="background-color: #f1f5f9;">
                            <th style="border: 1px solid #000; padding: 6px 10px; text-align: left; font-weight: bold; width: 50%;">Pernyataan / Soal</th>
                            <th style="border: 1px solid #000; padding: 6px 10px; text-align: left; font-weight: bold; width: 50%;">Pasangan Jawaban</th>
                        </tr>
                    </thead>
                    <tbody>
        `,(Z=o.matchingPairs)==null||Z.forEach((g,D)=>{let _=L(g.left||"");g.leftChart&&(_=j(g.leftChart,_));let R=L(g.right||"");g.rightChart&&(R=j(g.rightChart,R)),h+=`
            <tr style="border-bottom: 1px solid #000;">
                <td class="html-content" style="border: 1px solid #000; padding: 6px 10px;">
                    <span style="font-weight: bold; margin-right: 4px;">(${D+1})</span>
                    ${_}
                </td>
                <td class="html-content" style="border: 1px solid #000; padding: 6px 10px;">
                    <span style="font-weight: bold; margin-right: 4px;">(${String.fromCharCode(65+D)})</span>
                    ${R}
                </td>
            </tr>
          `}),h+=`
                    </tbody>
                </table>
            </div>
        `):o.questionType==="FILL_IN_THE_BLANK"?h+=`
            <div style="margin-top: 6px; margin-left: 30px; margin-bottom: 12px; font-size: 10pt; font-style: italic; color: #334155;">
                Jawaban: ..........................................................................................................................................
            </div>
        `:o.questionType==="ESSAY"&&(h+=`
            <div class="printable-item essay-part avoid-break" style="margin-top: 6px; margin-left: 30px; margin-bottom: 14px; border: 1.5px solid #cbd5e1; border-radius: 6px; padding: 10px 14px; background-color: #fafafa; width: calc(100% - 30px);">
                <p style="font-size: 8.5pt; font-weight: bold; color: #475569; text-transform: uppercase; letter-spacing: 0.08em; margin: 0 0 8px 0;">Lembar Jawaban / Uraian:</p>
                <div style="border-bottom: 1px dashed #94a3b8; height: 20px; margin-bottom: 8px;"></div>
                <div style="border-bottom: 1px dashed #94a3b8; height: 20px; margin-bottom: 8px;"></div>
                <div style="border-bottom: 1px dashed #94a3b8; height: 20px; margin-bottom: 8px;"></div>
                <div style="border-bottom: 1px dashed #94a3b8; height: 20px;"></div>
            </div>
        `);h+="</div>"}),h+="</div>"});const N=[],$=2;for(let n=0;n<e.length;n+=$)N.push(e.slice(n,n+$));let M="";N.forEach((n,f)=>{let l="";n.forEach(w=>{const r=e.findIndex(v=>v.code===w.code);l+=`
                <div style="margin-bottom: 20px; break-inside: avoid; page-break-inside: avoid;">
                    <div style="display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #0f172a; padding-bottom: 6px; margin-bottom: 12px;">
                        <div style="width: 24px; height: 24px; border-radius: 50%; background-color: #000; color: #fff; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; font-weight: 900; font-size: 12px;">${r+1}</div>
                        <h2 style="font-size: 14px; font-weight: 900; text-transform: uppercase; margin: 0;">${y(w.config.subject||"Kisi-Kisi")}</h2>
                    </div>
                    
                    <div class="keys-grid" style="display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; background-color: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #cbd5e1; box-sizing: border-box; width: 100%;">
            `,w.questions.forEach((v,T)=>{const o=y(ve(v));l+=`
                    <div style="font-size: 11px; display: flex; align-items: flex-start; gap: 6px; box-sizing: border-box;">
                        <span style="font-weight: 800; color: #64748b; min-width: 18px; text-align: right;">${T+1}.</span>
                        <span style="font-weight: 950; color: #0f172a; text-transform: uppercase; background-color: white; border: 1px solid #e2e8f0; border-radius: 4px; padding: 2px 4px; flex: 1; text-align: center; display: inline-block; word-break: break-all; min-height: 18px;">${o}</span>
                    </div>
                `}),l+=`
                    </div>
                </div>
            `}),M+=`
            <div class="page-container">
                <div style="flex: 1; display: flex; flex-direction: column; justify-content: flex-start; width: 100%; box-sizing: border-box;">
                    <div style="text-align: center; padding-bottom: 8px; margin-bottom: 16px; border-bottom: 4px solid black;">
                        <p style="font-weight: 900; letter-spacing: 0.2em; font-size: 10px; color: #dc2626; text-transform: uppercase; margin: 0 0 4px 0;">DOKUMEN SANGAT RAHASIA</p>
                        <h1 style="font-family: serif; font-size: 20px; font-weight: 900; text-transform: uppercase; margin: 0;">KUNCI JAWABAN RESMI</h1>
                        <p style="font-size: 10px; text-transform: uppercase; font-weight: bold; margin: 4px 0 0 0; color: #64748b;">Halaman ${f+1} dari ${N.length}</p>
                    </div>
                    ${l}
                </div>
                <div style="border-top: 1px solid #cbd5e1; padding-top: 8px; display: flex; justify-content: space-between; align-items: center; font-size: 9px; color: #64748b; font-family: sans-serif; margin-top: auto; width: 100%;">
                    <div style="font-weight: bold; text-transform: uppercase;">KUNCI JAWABAN RESMI</div>
                    <div style="font-weight: 900; letter-spacing: 0.1em;">DOKUMEN NEGARA - RAHASIA</div>
                </div>
            </div>
        `});let U="";e.forEach((n,f)=>{let l="";n.questions.forEach((w,r)=>{l+=`
        <tr>
          <td style="border: 1px solid #cbd5e1; padding: 6px; text-align: center;">${r+1}</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px;">${w.kisiKisi?L(w.kisiKisi):"-"}</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px;">${y(w.category||"-")}</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px; text-align: center;">${y(w.level||"-")}</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px; text-align: center; text-transform: capitalize;">${y(String(w.questionType||"").replace(/_/g," ").toLowerCase())}</td>
          <td style="border: 1px solid #cbd5e1; padding: 6px; text-align: center;">${y(w.scoreWeight||1)}</td>
        </tr>
      `}),U+=`
      <div class="page-container-flow" style="page-break-after: always; break-after: page; display: flex; flex-direction: column; min-height: calc(296.5mm - (${c==="thin"?"15mm":c==="thick"?"25mm":"20mm"} * 2));">
        <div style="flex: 1; display: flex; flex-direction: column; justify-content: flex-start; width: 100%; box-sizing: border-box;">
            <div style="text-align: center; padding-bottom: 8px; margin-bottom: 16px; border-bottom: 4px solid black;">
                <p style="font-weight: 900; letter-spacing: 0.2em; font-size: 10px; color: #475569; text-transform: uppercase; margin: 0 0 4px 0;">LAMPIRAN DOKUMEN</p>
                <h1 style="font-family: serif; font-size: 20px; font-weight: 900; text-transform: uppercase; margin: 0;">KISI-KISI MATERI SOAL</h1>
                <p style="font-size: 10px; text-transform: uppercase; font-weight: bold; margin: 4px 0 0 0; color: #64748b;">MODUL ${f+1}: ${y(n.config.subject||"UMUM")}</p>
            </div>
            
            <table style="width: 100%; border-collapse: collapse; font-size: 10px; font-family: 'Inter', sans-serif; margin-bottom: 24px;">
                <thead>
                    <tr style="background-color: #f1f5f9; color: #0f172a;">
                        <th style="border: 1px solid #cbd5e1; padding: 8px; width: 5%;">No</th>
                        <th style="border: 1px solid #cbd5e1; padding: 8px; width: 40%;">Materi / Kisi-Kisi</th>
                        <th style="border: 1px solid #cbd5e1; padding: 8px; width: 20%;">Kategori</th>
                        <th style="border: 1px solid #cbd5e1; padding: 8px; width: 10%;">Level</th>
                        <th style="border: 1px solid #cbd5e1; padding: 8px; width: 15%;">Jenis Soal</th>
                        <th style="border: 1px solid #cbd5e1; padding: 8px; width: 10%;">Bobot</th>
                    </tr>
                </thead>
                <tbody style="color: #334155;">
                    ${l}
                </tbody>
            </table>
        </div>
        <div style="border-top: 1px solid #cbd5e1; padding-top: 8px; display: flex; justify-content: space-between; align-items: center; font-size: 9px; color: #64748b; font-family: sans-serif; margin-top: auto; width: 100%;">
            <div style="font-weight: bold; text-transform: uppercase;">KISI-KISI MATERI SOAL</div>
            <div style="font-weight: 900; letter-spacing: 0.1em;">PLATFORM UJIAN CERDAS</div>
        </div>
      </div>
    `});const d=c==="thin"?"15mm":c==="thick"?"25mm":"20mm";return`
    <!DOCTYPE html>
    <html lang="id">
    <head>
        <meta charset="UTF-8">
        <title>${y(a)} - Platform Ujian Cerdas</title>
        <script src="https://cdn.jsdelivr.net/npm/chart.js"><\/script>
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.18.7/dist/katex.min.css">
        ${x}
        <style>
            @page {
                size: A4 portrait !important;
                margin: ${d} !important;
            }
            @media print {
                body {
                    background: white !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                body, .book-canvas, .book-canvas * {
                    visibility: visible !important;
                }
                .no-print {
                    display: none !important;
                }
                .page-break {
                    display: none !important;
                }
                .avoid-break {
                    page-break-inside: ${p==="never"?"auto":"avoid"} !important;
                    break-inside: ${p==="never"?"auto":"avoid"} !important;
                }
                .book-canvas {
                    width: 100% !important;
                    max-width: 100% !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    box-shadow: none !important;
                    background: white !important;
                }
                .page-container {
                    width: 100% !important;
                    height: calc(297mm - (${d} * 2)) !important;
                    min-height: calc(297mm - (${d} * 2)) !important;
                    max-height: calc(297mm - (${d} * 2)) !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    border: none !important;
                    box-sizing: border-box !important;
                    display: flex !important;
                    flex-direction: column !important;
                    justify-content: space-between !important;
                    page-break-after: always !important;
                    break-after: page !important;
                    page-break-inside: avoid !important;
                    break-inside: avoid !important;
                }
                .page-cover {
                    width: 100% !important;
                    height: calc(297mm - (${d} * 2)) !important;
                    min-height: calc(297mm - (${d} * 2)) !important;
                    max-height: calc(297mm - (${d} * 2)) !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    box-sizing: border-box !important;
                    border: none !important;
                    display: flex !important;
                    flex-direction: column !important;
                    page-break-after: always !important;
                    break-after: page !important;
                    page-break-inside: avoid !important;
                    break-inside: avoid !important;
                    overflow: hidden !important;
                }
                .page-frame-box {
                    border: 6px double #000000 !important;
                    padding: 8mm !important;
                    box-sizing: border-box !important;
                    width: 100% !important;
                    height: 100% !important;
                    min-height: 100% !important;
                    max-height: 100% !important;
                    display: flex !important;
                    flex-direction: column !important;
                    justify-content: space-between !important;
                }
                .page-container-flow {
                    width: 100% !important;
                    min-height: 0 !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    box-shadow: none !important;
                    border: none !important;
                    box-sizing: border-box !important;
                    page-break-after: always !important;
                    break-after: page !important;
                }
                .keys-grid {
                    grid-template-columns: repeat(5, 1fr) !important;
                }
            }
            body {
                font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                background-color: #f1f5f9;
                color: #0f172a;
                margin: 0;
                padding: 30px 0;
                orphans: 3;
                widows: 3;
            }
            .book-canvas {
                background-color: white;
                width: 210mm;
                margin: 0 auto;
                box-sizing: border-box;
                box-shadow: 0 10px 25px rgba(0,0,0,0.1);
                display: flex;
                flex-direction: column;
            }
            .page-container {
                position: relative;
                width: 210mm;
                height: auto;
                min-height: 297mm;
                padding: ${d};
                box-sizing: border-box;
                background: white;
                display: flex;
                flex-direction: column;
                justify-content: space-between;
                page-break-after: always;
                break-after: page;
            }
            .page-cover {
                position: relative;
                width: 210mm;
                height: 297mm;
                min-height: 297mm;
                max-height: 297mm;
                padding: ${d};
                box-sizing: border-box;
                background: white;
                display: flex;
                flex-direction: column;
                page-break-after: always;
                break-after: page;
                overflow: hidden;
            }
            .page-frame-box {
                border: 6px double #000000;
                padding: 8mm;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                display: flex;
                flex-direction: column;
                justify-content: space-between;
            }
            .page-container-flow {
                position: relative;
                width: 210mm;
                min-height: 297mm;
                padding: ${d};
                box-sizing: border-box;
                background: white;
                page-break-after: always;
                break-after: page;
            }
            .page-break {
                display: none !important;
            }
            .avoid-break {
                page-break-inside: ${p==="never"?"auto":"avoid"};
                break-inside: ${p==="never"?"auto":"avoid"};
            }
            .chart-wrapper {
                width: 100%;
                max-width: 550px;
                margin: 15px auto;
                page-break-inside: avoid;
                text-align: center;
            }
            img {
                max-width: 100%;
                height: auto;
                object-fit: contain;
                border-radius: 4px;
            }
            table {
                border-collapse: collapse;
                width: 100%;
                margin: 10px 0;
            }
            table, th, td {
                border: 1px solid #cbd5e1;
                padding: 8px;
            }
            .option-item .option-content p {
                display: inline;
                margin: 0 !important;
            }
            .math-visual {
                font-size: 1em !important;
                vertical-align: baseline !important;
                line-height: normal !important;
            }
            .katex {
                font-size: 1.10em !important;
                line-height: 1.2 !important;
                text-indent: 0 !important;
            }
            .katex .katex {
                font-size: 1em !important;
            }
            .katex .msupsub .katex-sizing.reset-size6.size3,
            .katex .msupsub .sizing.reset-size6.size3,
            .katex .op-limits .katex-sizing.reset-size6.size3,
            .katex .op-limits .sizing.reset-size6.size3,
            .katex .katex-sizing.reset-size6.size3,
            .katex .sizing.reset-size6.size3 {
                font-size: 0.68em !important;
            }
            .katex .msupsub .katex-sizing.reset-size6.size1,
            .katex .msupsub .sizing.reset-size6.size1,
            .katex .op-limits .katex-sizing.reset-size6.size1,
            .katex .op-limits .sizing.reset-size6.size1,
            .katex .sqrt .root .katex-sizing.reset-size6.size3,
            .katex .sqrt .root .sizing.reset-size6.size3,
            .katex .sqrt .root .katex-sizing.reset-size6.size1,
            .katex .sqrt .root .sizing.reset-size6.size1,
            .katex .katex-sizing.reset-size6.size1,
            .katex .sizing.reset-size6.size1 {
                font-size: 0.54em !important;
            }
            .katex * {
                text-indent: 0 !important;
            }
        </style>
    </head>
    <body>
        <div class="book-canvas">
            <!-- Cover Page -->
            <div class="page-container page-cover" style="page-break-after: always; break-after: page;">
                <div class="page-frame-box">
                    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid black; padding-bottom: 10px;">
                        <div style="border: 2px solid black; padding: 5px 12px; font-size: 11px; font-weight: 800; display: inline-block; background-color: white; line-height: 1; text-transform: uppercase;">DOKUMEN NEGARA</div>
                        <div style="text-align: center;">
                            <p style="font-family: serif; font-weight: bold; font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase; margin: 0 0 2px 0;">REPUBLIK INDONESIA</p>
                            <p style="font-size: 11px; font-weight: 900; text-transform: uppercase; margin: 0; color: #0f172a; letter-spacing: 0.06em;">PLATFORM UJIAN CERDAS</p>
                        </div>
                        <div style="border: 2px solid black; padding: 5px 12px; font-size: 11px; font-weight: 800; font-style: italic; display: inline-block; background-color: white; line-height: 1; text-transform: uppercase;">SANGAT RAHASIA</div>
                    </div>

                    <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; margin: auto 0; padding: 16px 0;">
                        <div style="display: flex; justify-content: center; margin-bottom: 20px; width: 100%;">
                            <div style="width: 88px; height: 88px; padding: 10px; border: 3px solid black; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; background-color: white;">
                                <div style="box-sizing: border-box; width: 62px; height: 62px; border: 2px dashed black; border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center;">
                                    <span style="font-family: serif; font-size: 22px; font-weight: 900; letter-spacing: -0.05em; line-height: 1.1; margin: 0;">BSR</span>
                                    <span style="font-size: 6.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.15em; line-height: 1.1; margin: 2px 0 0 0;">SOAL RESMI</span>
                                </div>
                            </div>
                        </div>

                        <h1 style="font-family: serif; font-size: 26px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.03em; line-height: 1.25; max-width: 580px; margin: 0 0 10px 0; color: black; text-align: center;">
                            ${y(a)}
                        </h1>
                        <p style="font-size: 12.5px; font-weight: bold; color: #475569; letter-spacing: 0.1em; text-transform: uppercase; margin: 0 0 20px 0; text-align: center;">
                            ${y(s)}
                        </p>

                        <div style="width: 100%; max-width: 480px; border: 3px double black; padding: 14px 18px; background-color: white; text-align: left; box-sizing: border-box;">
                            <p style="text-align: center; font-weight: 900; text-transform: uppercase; letter-spacing: 0.12em; font-size: 10.5px; border-bottom: 2px solid black; padding-bottom: 6px; margin: 0 0 10px 0;">IDENTITAS KUMPULAN SOAL</p>
                            <table style="width: 100%; font-size: 11.5px; border: none; border-collapse: collapse;">
                                <tr style="border: none;">
                                    <td style="border: none; padding: 4px 0; width: 130px; text-transform: uppercase; color: #64748b; font-weight: bold;">Jenis Dokumen</td>
                                    <td style="border: none; padding: 4px; width: 10px;">:</td>
                                    <td style="border: none; padding: 4px 0; font-weight: bold; text-transform: uppercase;">Buku Kumpulan Soal Resmi (BSR)</td>
                                </tr>
                                <tr style="border: none; border-top: 1px solid #e2e8f0;">
                                    <td style="border: none; padding: 4px 0; text-transform: uppercase; color: #64748b; font-weight: bold;">Total Modul</td>
                                    <td style="border: none; padding: 4px;">:</td>
                                    <td style="border: none; padding: 4px 0; font-weight: bold;">${e.length} Modul Kisi-Kisi</td>
                                </tr>
                                <tr style="border: none; border-top: 1px solid #e2e8f0;">
                                    <td style="border: none; padding: 4px 0; text-transform: uppercase; color: #64748b; font-weight: bold;">Total Soal</td>
                                    <td style="border: none; padding: 4px;">:</td>
                                    <td style="border: none; padding: 4px 0; font-weight: bold;">${e.reduce((n,f)=>n+f.questions.length,0)} Butir Soal</td>
                                </tr>
                                <tr style="border: none; border-top: 1px solid #e2e8f0;">
                                    <td style="border: none; padding: 4px 0; text-transform: uppercase; color: #64748b; font-weight: bold;">Tahun Pelajaran</td>
                                    <td style="border: none; padding: 4px;">:</td>
                                    <td style="border: none; padding: 4px 0; font-weight: bold;">${je()}</td>
                                </tr>
                                <tr style="border: none; border-top: 1px solid #e2e8f0;">
                                    <td style="border: none; padding: 5px 0; text-transform: uppercase; color: #64748b; font-weight: bold;">Hak Akses</td>
                                    <td style="border: none; padding: 5px;">:</td>
                                    <td style="border: none; padding: 5px 0;"><span style="font-weight: 800; font-size: 9.5px; padding: 3px 8px; border: 1px solid black; background-color: #f8fafc; display: inline-block;">GURU / PENGAWAS</span></td>
                                </tr>
                            </table>
                        </div>
                    </div>

                    <div style="border-top: 1px solid #000; padding-top: 8px; display: flex; justify-content: space-between; align-items: center; font-size: 8.5pt;">
                        <p style="font-weight: 900; text-transform: uppercase; letter-spacing: 0.1em; margin: 0; color: #334155;">PLATFORM UJIAN CERDAS INDONESIA</p>
                        <p style="font-weight: 600; margin: 0; color: #64748b;">Dicetak: ${new Date().toLocaleDateString("id-ID",{year:"numeric",month:"long",day:"numeric"})}</p>
                    </div>
                </div>
            </div>

            <!-- Petunjuk Umum Page -->
            <div class="page-container page-cover" style="page-break-after: always; break-after: page;">
                <div class="page-frame-box">
                    <div style="flex: 1; display: flex; flex-direction: column; justify-content: flex-start;">
                        <div style="border-bottom: 3px solid black; padding-bottom: 10px; margin-bottom: 16px; text-align: center;">
                            <h2 style="font-family: serif; font-size: 20px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.08em; margin: 0;">PETUNJUK UMUM</h2>
                            <p style="font-size: 9.5px; color: #64748b; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; margin: 3px 0 0 0;">PEDOMAN PELAKSANAAN UJIAN & EVALUASI BELAJAR</p>
                        </div>
                        <div style="font-size: 11.5px; line-height: 1.55; text-align: justify; color: #1e293b;">
                            <p style="font-weight: bold; color: #0f172a; margin-bottom: 10px;">Sebelum menguji atau membagikan naskah soal di dalam buku ini, mohon perhatikan pedoman penting berikut:</p>
                            <ol style="padding-left: 18px; display: flex; flex-direction: column; gap: 8px; margin: 0;">
                                <li><strong>Pembacaan Doa:</strong> Awali pelaksanaan kegiatan belajar, evaluasi, ataupun pengujian dengan berdoa bersama demi kelancaran dan kesuksesan bersama.</li>
                                <li><strong>Verifikasi Modul:</strong> Periksa kesesuaian dan kelengkapan butir soal seluruh modul materi (${e.length} Modul) sebelum didistribusikan kepada peserta didik.</li>
                                <li><strong>Pilihan Ganda:</strong> Pilihlah satu jawaban yang paling tepat dengan menyilang atau menghitamkan huruf A, B, C, D, atau E. Opsi berkarakter pendek telah disusun rapi dalam 2 kolom untuk efisiensi ruang dan keterbacaan optimal.</li>
                                <li><strong>Pilihan Ganda Kompleks:</strong> Pilihan ganda kompleks mengizinkan siswa memilih lebih dari satu jawaban yang benar dengan memberi tanda centang/silang pada kotak opsi [A], [B], [C], [D] yang sesuai.</li>
                                <li><strong>Soal Benar-Salah:</strong> Untuk soal berpola Benar atau Salah, berikan tanda silang atau centang pada lingkaran pilihan tabel pernyataan yang tersedia.</li>
                                <li><strong>Soal Menjodohkan:</strong> Pasangkan nomor pernyataan di kolom sebelah kiri dengan huruf pilihan jawaban di kolom sebelah kanan yang merupakan pasangan tepat.</li>
                                <li><strong>Soal Isian Singkat:</strong> Tuliskan jawaban singkat, lugas, dan terarah pada baris titik-titik yang disediakan.</li>
                                <li><strong>Soal Uraian / Esai:</strong> Gunakan lembar garis pengerjaan di bawah butir soal esai untuk menjabarkan rincian rumus, hitungan, atau argumen tulisan tangan secara rapi.</li>
                                <li><strong>Kunci Jawaban Resmi:</strong> Kunci jawaban resmi terlampir pada halaman penutup dokumen ini. Pisahkan lembar kunci jawaban sebelum naskah dibagikan kepada peserta ujian.</li>
                                <li><strong>Kisi-Kisi Materi:</strong> Lampiran kisi-kisi dan level kognitif terlampir di lembar akhir untuk keperluan arsip penilaian dan rekapitulasi guru.</li>
                            </ol>
                        </div>
                    </div>
                    
                    <div style="margin-top: 16px;">
                        <div style="border-top: 2px solid #000; padding-top: 8px; text-align: center; font-size: 10px; font-weight: 900; letter-spacing: 0.12em; text-transform: uppercase;">PRESTASI PENTING &bull; JUJUR YANG UTAMA</div>
                    </div>
                </div>
            </div>

            <!-- Materi Soal Ujian -->
            ${h}

            <!-- Kunci Jawaban Page -->
            ${M}

            <!-- Kisi Kisi Page -->
            ${U}
        </div>

        <script src="https://cdn.jsdelivr.net/npm/katex@0.18.7/dist/katex.min.js"><\/script>
        <script>
            ${k}
        <\/script>
        <script>
            const checkAndRun = () => {
                const images = Array.from(document.images);
                const isLoaded = images.every(img => img.complete);
                if (!isLoaded) {
                    setTimeout(checkAndRun, 100);
                    return;
                }
                
                if (window.katex) {
                    document.querySelectorAll('.math-visual[data-latex]').forEach(el => {
                        try {
                            const latex = el.getAttribute('data-latex');
                            if (latex && (!el.querySelector('.katex') || el.innerHTML.trim() === '')) {
                                const isBlock = el.style.display === 'block';
                                el.innerHTML = window.katex.renderToString(latex, {
                                    throwOnError: false,
                                    displayMode: isBlock
                                });
                            }
                        } catch (e) {
                            console.error('KaTeX error:', e);
                        }
                    });
                }
                
                setTimeout(() => {
                    window.print();
                }, 500);
            };
            setTimeout(checkAndRun, 500);
        <\/script>
    </body>
    </html>
    `},ze=({profile:e})=>{const[a,s]=A.useState([]),[i,m]=A.useState([]),[c,p]=A.useState(!0),[x,b]=A.useState(!1),[k,j]=A.useState(""),[E,I]=A.useState("idle"),[L,h]=A.useState(""),[N,$]=A.useState("Buku Kumpulan Soal Resmi"),[M,U]=A.useState("Disusun oleh Super Admin"),[d,n]=A.useState("normal"),[f,l]=A.useState("normal"),[w,r]=A.useState("normal"),[v,T]=A.useState("auto");A.useEffect(()=>{ae(void 0,null,function*(){p(!0);try{const S=yield ue.getExams(e,{includeQuestions:!0}),z=Object.values(S).map(C=>({exam:C,subject:C.config.subject,examType:C.config.examType||"",school:C.authorSchool||"",count:C.questions.length,code:C.code}));s(z)}catch(S){console.error("Gagal memuat ujian:",S)}p(!1)})},[e]);const o=A.useMemo(()=>{const u=k.toLowerCase();return a.filter(S=>{var z,C,P,B;return(((z=S.subject)==null?void 0:z.toLowerCase())||"").includes(u)||(((C=S.examType)==null?void 0:C.toLowerCase())||"").includes(u)||(((P=S.school)==null?void 0:P.toLowerCase())||"").includes(u)||(((B=S.code)==null?void 0:B.toLowerCase())||"").includes(u)})},[a,k]),K=A.useCallback(u=>{if(i.find(z=>z.code===u.code))return;const S=G({},u.exam);S.questions&&(S.questions=S.questions.map(z=>ke(z))),m(z=>[...z,S])},[i]),O=A.useCallback(u=>{m(S=>S.filter(z=>z.code!==u))},[]),H=A.useCallback(()=>{b(!0),I("generating");try{const u=window.open("","_blank");if(!u)throw new Error("Pop-up blocker mencegah pembukaan tab baru. Mohon izinkan pop-up untuk situs ini.");const S=Array.from(document.querySelectorAll('style, link[rel="stylesheet"]')).map(C=>{if(C.tagName==="LINK"){const B=(C.href||"").trim();return/^(https?:\/\/|\/)/i.test(B)?`<link rel="stylesheet" href="${B.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/'/g,"&#39;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}">`:""}let P=C.innerHTML||"";return(P.includes("visibility: hidden")||P.includes("visibility:hidden"))&&(P=P.replace(/body\s*\*\s*\{\s*visibility:\s*hidden\s*(!important)?\s*;?\s*\}/g,"/* stripped hiding rule */")),`<style>${P}</style>`}).join(`
`),z=Ae({selectedExams:i,bookTitle:N,bookSubtitle:M,fontSize:d,lineSpacing:f,paperMargin:w,keepTogether:v,styleTags:S});u.document.open(),u.document.write(z),u.document.close(),I("success")}catch(u){console.error("Gagal memproses dokumen cetak buku:",u),I("error"),h(u instanceof Error?u.message:String(u))}finally{b(!1)}},[i,N,M,d,f,w,v]);return{exams:a,selectedExams:i,isLoading:c,isPrinting:x,searchTerm:k,printStatus:E,printErrorMsg:L,bookTitle:N,bookSubtitle:M,fontSize:d,lineSpacing:f,paperMargin:w,keepTogether:v,setSearchTerm:j,setBookTitle:$,setBookSubtitle:U,setFontSize:n,setLineSpacing:l,setPaperMargin:r,setKeepTogether:T,filteredExams:o,handleSelect:K,handleDeselect:O,handleDownload:H}},Ce=e=>t.jsx("svg",J(G({},e),{xmlns:"http://www.w3.org/2000/svg",fill:"none",viewBox:"0 0 24 24",strokeWidth:1.5,stroke:"currentColor",children:t.jsx("path",{strokeLinecap:"round",strokeLinejoin:"round",d:"M6.728 9.75h10.544c.905 0 1.637.732 1.637 1.637v4.09c0 .905-.732 1.637-1.637 1.637H6.728a1.637 1.637 0 01-1.637-1.637v-4.09c0-.905-1.637-1.637 1.637-1.637zM6.75 3.75h10.5a.75.75 0 01.75.75v5.25H6v-5.25a.75.75 0 01.75-.75zM16.5 17.25v2.25a.75.75 0 01-.75.75H8.25a.75.75 0 01-.75-.75v-2.25h9z"})})),Ne=e=>t.jsx("svg",J(G({},e),{xmlns:"http://www.w3.org/2000/svg",fill:"none",viewBox:"0 0 24 24",strokeWidth:1.5,stroke:"currentColor",children:t.jsx("path",{strokeLinecap:"round",strokeLinejoin:"round",d:"M12 9v6m3-3H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z"})})),Te=e=>t.jsx("svg",J(G({},e),{xmlns:"http://www.w3.org/2000/svg",fill:"none",viewBox:"0 0 24 24",strokeWidth:1.5,stroke:"currentColor",children:t.jsx("path",{strokeLinecap:"round",strokeLinejoin:"round",d:"M15 12H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z"})})),Be=({profile:e})=>{A.useEffect(()=>{ie(document);const r=setTimeout(()=>ie(document),200);return()=>clearTimeout(r)},[]);const{selectedExams:a,isLoading:s,isPrinting:i,searchTerm:m,printStatus:c,printErrorMsg:p,bookTitle:x,bookSubtitle:b,fontSize:k,lineSpacing:j,paperMargin:E,keepTogether:I,setSearchTerm:L,setBookTitle:h,setBookSubtitle:N,setFontSize:$,setLineSpacing:M,setPaperMargin:U,setKeepTogether:d,filteredExams:n,handleSelect:f,handleDeselect:l,handleDownload:w}=ze({profile:e});return s?t.jsx("div",{className:"p-8 text-center text-slate-500",children:"Memuat data soal..."}):t.jsx("div",{className:"p-3 sm:p-8",children:t.jsxs("div",{className:"print:hidden",children:[t.jsxs("div",{className:"flex items-center justify-between gap-3 mb-4 sm:mb-6",children:[t.jsxs("div",{className:"flex items-center gap-2.5 sm:gap-3 min-w-0",children:[t.jsx(fe,{className:"w-7 h-7 sm:w-8 sm:h-8 text-indigo-600 dark:text-indigo-400 shrink-0"}),t.jsx("h2",{className:"text-xl sm:text-2xl font-bold text-slate-800 dark:text-white truncate",children:"Generator Buku Soal"})]}),t.jsx(re,{title:"Generator Buku Soal",description:"Gabungkan beberapa paket ujian menjadi buku soal siap cetak PDF dengan pengaturan ukuran huruf, jarak baris, margin kertas, serta pemisahan halaman otomatis."})]}),t.jsxs("div",{className:"grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-8",children:[t.jsxs("div",{className:"bg-white dark:bg-slate-900 rounded-xl shadow-sm p-4 sm:p-5 border border-slate-200 dark:border-slate-800",children:[t.jsx("h3",{className:"font-bold text-base sm:text-lg mb-3 sm:mb-4 text-slate-800 dark:text-white",children:"Pilih Sumber Soal"}),t.jsxs("div",{className:"relative mb-3 sm:mb-4",children:[t.jsx(ye,{className:"w-5 h-5 absolute left-3 top-2.5 text-slate-400"}),t.jsx("input",{type:"text",placeholder:"Cari pelajaran, sekolah, atau tipe...",value:m,onChange:r=>L(r.target.value),className:"w-full pl-10 pr-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none text-sm"})]}),t.jsxs("div",{className:"overflow-y-auto h-[320px] sm:h-[400px] space-y-2 pr-1 sm:pr-2 custom-scrollbar relative",children:[n.map(r=>t.jsxs("div",{className:"flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700/50 rounded-xl transition-all hover:border-indigo-300 dark:hover:border-indigo-500/50",children:[t.jsxs("div",{className:"min-w-0 pr-3",children:[t.jsxs("p",{className:"font-bold text-slate-800 dark:text-slate-200 truncate text-sm",children:[r.subject," ",r.examType?`- ${r.examType}`:""]}),t.jsxs("p",{className:"text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums",children:[r.school||"Sekolah Tidak Diketahui"," • ",r.count," ","Soal"]}),t.jsx("p",{className:"text-[10px] font-mono text-slate-400 mt-1",children:r.code})]}),t.jsx("button",{type:"button",onClick:()=>f(r),disabled:!!a.find(v=>v.code===r.code),"aria-label":`Tambahkan ${r.subject} ke buku`,className:"min-w-[40px] min-h-[40px] p-2 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-800/50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors shrink-0 flex items-center justify-center",children:t.jsx(Ne,{className:"w-5 h-5"})})]},r.code)),n.length===0&&t.jsx("div",{className:"text-center p-8 text-slate-500 text-sm",children:"Tidak ada ujian ditemukan."})]})]}),t.jsxs("div",{className:"bg-white dark:bg-slate-900 rounded-xl shadow-sm p-4 sm:p-5 border border-slate-200 dark:border-slate-800 flex flex-col md:min-h-[660px]",children:[t.jsx("h3",{className:"font-bold text-base sm:text-lg mb-3 sm:mb-4 text-slate-800 dark:text-white",children:"Pengaturan Buku"}),t.jsxs("div",{className:"space-y-4 mb-4 shrink-0",children:[t.jsxs("div",{className:"grid grid-cols-1 sm:grid-cols-2 gap-3",children:[t.jsxs("div",{children:[t.jsx("label",{className:"block text-[11px] font-bold text-slate-500 uppercase mb-1",children:"Judul Buku"}),t.jsx("input",{type:"text",value:x,onChange:r=>h(r.target.value),className:"w-full px-3 py-2 sm:py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"})]}),t.jsxs("div",{children:[t.jsx("label",{className:"block text-[11px] font-bold text-slate-500 uppercase mb-1",children:"Sub Judul / Keterangan"}),t.jsx("input",{type:"text",value:b,onChange:r=>N(r.target.value),className:"w-full px-3 py-2 sm:py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm"})]})]}),t.jsxs("div",{className:"bg-indigo-50/20 dark:bg-slate-800/20 border border-slate-100 dark:border-slate-800 rounded-xl p-3.5 space-y-3 shrink-0",children:[t.jsxs("div",{className:"flex items-center justify-between gap-2",children:[t.jsxs("p",{className:"text-[11px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider flex items-center gap-1.5",children:[t.jsx(ge,{className:"w-3.5 h-3.5 shrink-0"}),t.jsx("span",{children:"Tata Letak & Toleransi Cetak"})]}),t.jsx(re,{title:"Pemisahan Halaman Auto Repair",description:"Pemisahan Auto Repair mencegah soal pendek terputus di akhir halaman, namun mengizinkan soal panjang atau tabel terpecah agar bagian bawah kertas tidak kosong atau meluap."})]}),t.jsxs("div",{className:"grid grid-cols-2 gap-3 text-xs",children:[t.jsxs("div",{children:[t.jsx("label",{className:"block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase mb-1",children:"Ukuran Huruf"}),t.jsxs("select",{value:k,onChange:r=>$(r.target.value),className:"w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 outline-none",children:[t.jsx("option",{value:"small",children:"Kecil (10.5pt)"}),t.jsx("option",{value:"normal",children:"Sedang (11.5pt)"}),t.jsx("option",{value:"large",children:"Besar (12.5pt)"})]})]}),t.jsxs("div",{children:[t.jsx("label",{className:"block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase mb-1",children:"Jarak Baris"}),t.jsxs("select",{value:j,onChange:r=>M(r.target.value),className:"w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 outline-none",children:[t.jsx("option",{value:"tight",children:"Rapat (1.35)"}),t.jsx("option",{value:"normal",children:"Sedang (1.55)"}),t.jsx("option",{value:"relaxed",children:"Longgar (1.80)"})]})]})]}),t.jsxs("div",{className:"grid grid-cols-2 gap-3 text-xs",children:[t.jsxs("div",{children:[t.jsx("label",{className:"block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase mb-1",children:"Margin Halaman"}),t.jsxs("select",{value:E,onChange:r=>U(r.target.value),className:"w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 outline-none",children:[t.jsx("option",{value:"thin",children:"Tipis (15mm)"}),t.jsx("option",{value:"normal",children:"Sedang (20mm)"}),t.jsx("option",{value:"thick",children:"Tebal (25mm)"})]})]}),t.jsxs("div",{children:[t.jsx("label",{className:"block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase mb-1",children:"Pemisahan Halaman"}),t.jsxs("select",{value:I,onChange:r=>d(r.target.value),className:"w-full px-2 py-1.5 border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 outline-none",children:[t.jsx("option",{value:"auto",children:"Auto Repair (Saran)"}),t.jsx("option",{value:"always",children:"Selalu Utuh"}),t.jsx("option",{value:"never",children:"Bebas Terpotong"})]})]})]}),t.jsxs("p",{className:"hidden sm:block text-[9px] text-slate-400 dark:text-slate-500 leading-normal",children:["*Pemisahan ",t.jsx("strong",{children:"Auto Repair"})," mencegah soal pendek terputus, namun mengizinkan soal panjang / tabel terpecah agar bagian bawah kertas tidak kosong atau meluap."]})]})]}),t.jsx("div",{className:"flex items-center justify-between mb-2",children:t.jsxs("h4",{className:"font-bold text-sm text-slate-700 dark:text-slate-300 tabular-nums",children:["Soal Terpilih (",a.length,")"]})}),t.jsxs("div",{className:"flex-1 overflow-y-auto space-y-2 pr-1 sm:pr-2 mb-4 custom-scrollbar min-h-[140px]",children:[a.map(r=>t.jsxs("div",{className:"flex items-center justify-between p-2.5 bg-indigo-50/50 dark:bg-indigo-900/10 border border-indigo-100 dark:border-indigo-900/30 rounded-lg group",children:[t.jsxs("div",{className:"min-w-0 pr-2",children:[t.jsx("p",{className:"font-bold text-sm text-slate-800 dark:text-slate-200 truncate",children:r.config.subject}),t.jsxs("p",{className:"text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums",children:[r.questions.length," Soal • ",r.code]})]}),t.jsx("button",{type:"button",onClick:()=>l(r.code),"aria-label":`Hapus ${r.config.subject} dari buku`,className:"min-w-[40px] min-h-[40px] p-2 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/30 rounded-md transition-colors opacity-80 group-hover:opacity-100 shrink-0 flex items-center justify-center",title:"Hapus dari buku",children:t.jsx(Te,{className:"w-5 h-5"})})]},r.code)),a.length===0&&t.jsxs("div",{className:"text-center p-6 sm:p-8 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl text-slate-400 text-sm font-medium",children:["Belum ada soal terpilih.",t.jsx("br",{}),t.jsx("span",{className:"text-xs font-normal",children:"Pilih ujian dari daftar sumber soal."})]})]}),c==="error"&&t.jsx("div",{className:"mb-3 p-3 bg-rose-50 dark:bg-rose-900/20 border border-rose-100 dark:border-rose-800/40 rounded-lg text-xs text-rose-600 dark:text-rose-400",children:p||"Gagal membuat dokumen."}),t.jsxs("button",{type:"button",onClick:w,disabled:a.length===0||i,className:"w-full min-h-[44px] shrink-0 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:hover:bg-indigo-600 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition-all shadow-md active:scale-[0.98]",children:[i?t.jsx("div",{className:"w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"}):t.jsx(Ce,{className:"w-5 h-5"}),t.jsx("span",{children:i?"Menyiapkan Unduhan...":"Unduh PDF Buku"})]})]})]})]})})};export{Be as BookGeneratorView,Be as default};
