// Static room dressing. Bake small parts into a single indexed surface per design.
(function () {
    'use strict';
    const names = ['NIGHT SHIFT TERMINAL','TAPE TRANSFER DECK','STAFF LOCKERS','VENDING MACHINE',
        'WAITING BENCH','CLEANING TROLLEY','RELAY RACK','RECORDS SHELVES',
        'PRESSURE TANKS','COFFEE STATION','BACKUP GENERATOR','PATCH PANEL',
        'GRAMOPHONE','CABINET GRAMOPHONE','CARD CATALOG','OFFICE COPIER',
        'WAITING SOFA','ARCHIVE BOOKCASE','PAYPHONE STAND','STACKED TV CART'];
    const atlasRows = 8;
    const cache = new Map();
    const dark = 0x252825, black = 0x111514, metal = 0x777b72, edge = 0xb2ae94;
    const cream = 0xbab18a, pine = 0x486255, wood = 0x775037, rust = 0xa34429;
    const brass = 0xd8a452, teal = 0x478582, cloth = 0x735338;
    let surface, print;
    function init() {
        surface = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.71, metalness:.18});
        const c = document.createElement('canvas');
        c.width=1024; c.height=atlasRows*128;
        const g = c.getContext('2d');
        const text = ['STAFF ONLY','UNIT 04','COLD DRINKS','OUT OF ORDER','DANGER   480 V','ARCHIVE  1987',
            'DO NOT ERASE','PROPERTY OF BLDG 6','WET FLOOR','SERVICE  02','OFFLINE','DO NOT OPEN',
            'MONITOR  B','PRESSURE','PERSONNEL','LINE   01',
            'GRAMOPHONE','78 RPM','CARD CATALOG','COPY ROOM','PAPER JAM','REFERENCE',
            'PAYPHONE','COIN ONLY','AV CART','CH 03','RECORDS','FILE COPY',
            'PLEASE WAIT','A - D','E - L','M - Z'];
        text.forEach((line,i)=>{
            const x=(i%4)*256, y=Math.floor(i/4)*128;
            const tape=i===3 || i===6 || i===11 || i===20;
            const lcd=i===10 || i===28;
            g.fillStyle=tape?'#b94829':lcd?'#172e26':'#d3bc80';
            g.fillRect(x,y,256,128);
            g.fillStyle=tape?'#ffe7b3':lcd?'#90d998':'#312c20';
            g.font='bold 32px monospace'; g.textAlign='center';
            g.fillText(line,x+128,y+70,226);
            g.fillRect(x+14,y+17,228,4);
            g.fillRect(x+14,y+100,228,4);
            for(let j=0;j<25;j++) g.fillRect(x+16+j*4,y+82,1+j%3,11);
            g.font='13px monospace'; g.fillText('L0 / '+(103+i*17),x+194,y+93);
        });
        const map=new THREE.CanvasTexture(c);
        map.encoding=THREE.sRGBEncoding;
        map.anisotropy=2;
        print=new THREE.MeshBasicMaterial({map, color:0xd8cda5});
    }

    function design(id) {
        if(cache.has(id)) return cache.get(id);
        if(!surface) init();
        const batch = () => ({p:[],n:[],uv:[],c:[],idx:[]});
        const body=batch(), labels=batch();
        const cube=new THREE.BoxGeometry(), disk=new THREE.CylinderGeometry(1,1,1,14);
        const plane=new THREE.PlaneGeometry();
        const point=new THREE.Vector3(), normal=new THREE.Vector3(), tint=new THREE.Color();
        const matrix=new THREE.Matrix4(), nm=new THREE.Matrix3();
        const half=Math.PI/2;
        function part(geo,x,y,z,w,h,d,color,rx=0,ry=0,rz=0,tile=-1) {
            const b=tile<0?body:labels, offset=b.p.length/3;
            matrix.makeRotationFromEuler(new THREE.Euler(rx,ry,rz));
            matrix.scale(point.set(w,h,d));
            matrix.setPosition(x,y,z);
            nm.getNormalMatrix(matrix);
            tint.setHex(color);
            const a=geo.attributes;
            for(let i=0;i<a.position.count;i++){
                point.fromBufferAttribute(a.position,i).applyMatrix4(matrix);
                normal.fromBufferAttribute(a.normal,i).applyMatrix3(nm).normalize();
                b.p.push(point.x,point.y,point.z);
                b.n.push(normal.x,normal.y,normal.z);
                const wear=.72+.22*Math.min(1,point.y*2)+.055*Math.sin(37*point.x+19*point.y+7*point.z);
                b.c.push(tint.r*wear,tint.g*wear,tint.b*wear);
                if(tile>=0) b.uv.push(((tile%4)+.02+.96*a.uv.getX(i))/4,(atlasRows-1-Math.floor(tile/4)+.02+.96*a.uv.getY(i))/atlasRows);
            }
            for(let i=0;i<geo.index.count;i++) b.idx.push(offset+geo.index.getX(i));
        }
        const box=(x,y,z,w,h,d,m,rx,ry,rz)=>part(cube,x,y,z,w,h,d,m,rx,ry,rz);
        const cyl=(x,y,z,r,h,m,rx=0,rz=0)=>part(disk,x,y,z,r,h,r,m,rx,0,rz);
        const tag=(x,y,z,w,h,index,tilt=0)=>part(plane,x,y,z,w,h,1,cream,0,0,tilt,index);
        function cable(points,r=.012,m=black){
            const path=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
            part(new THREE.TubeGeometry(path,18,r,5,false),0,0,0,1,1,1,m);
        }
        function cabinet(w,h,d,m){
            box(0,.048,0,w-.066,.096,d-.055,dark);
            box(0,h/2+.045,0,w,h-.09,d,m);
            box(0,h+.009,0,w+.025,.022,d+.024,edge);
        }
        function desk(){
            for(const x of [-.62,.62]) for(const z of [-.265,.265]) box(x,.365,z,.046,.73,.046,metal);
            box(0,.48,-.28,1.24,.37,.034,wood);
            box(0,.745,0,1.42,.055,.72,wood);
            box(0,.761,.362,1.42,.012,.007,edge);
        }
        function vents(x,y,z,w,count){
            for(let i=0;i<count;i++) box(x,y+i*.029,z,w,.011,.012,dark);
        }
        function wheels(){
            for(const x of [-.4,.4]) for(const z of [-.235,.235]){
                cyl(x,.09,z,.09,.052,black,half);
                cyl(x,.09,z,.041,.06,metal,half);
                box(x,.16,z,.035,.14,.026,metal);
            }
        }
        switch(id){
        case 0:
            desk();
            box(-.13,.848,-.084,.68,.15,.46,cream);
            box(.036,.86,.15,.2,.032,.014,black);
            box(-.13,1.137,-.08,.5,.43,.405,cream);
            box(-.13,1.15,.132,.432,.345,.029,dark);
            box(-.13,1.15,.149,.394,.31,.012,0x122721);
            tag(-.13,1.15,.157,.26,.09,10);
            for(let i=0;i<8;i++) box(-.13,1.28-i*.035,.156,.38,.003,.001,0x3a5642);
            box(-.14,.79,.25,.58,.034,.188,cream);
            for(let j=0;j<4;j++) for(let i=0;i<14;i++)
                box(-.397+.039*i,.812,.197+j*.036,.033,.014,.03,i===13?metal:edge);
            cyl(.43,.849,.17,.063,.153,teal);
            cyl(.43,.927,.17,.054,.004,wood);
            cable([[.48,.905,.17],[.54,.892,.17],[.54,.834,.17],[.48,.835,.17]],.009,teal);
            cable([[-.38,.79,.18],[-.55,.8,.12],[-.55,.8,-.29],[-.38,.81,-.31]]);
            break;
        case 1:
            desk();
            box(-.12,1.12,-.08,.83,.695,.32,wood);
            box(-.12,1.12,.09,.78,.64,.035,metal);
            for(const x of [-.31,.07]){
                cyl(x,1.236,.145,.174,.07,black,half);
                cyl(x,1.236,.187,.179,.014,edge,half);
                for(let i=0;i<3;i++){
                    const a=i*2*Math.PI/3;
                    cyl(x+.103*Math.cos(a),1.236+.103*Math.sin(a),.196,.048,.008,dark,half);
                }
                cyl(x,1.236,.207,.026,.024,brass,half);
                box(x,.923,.113,.135,.078,.022,cream);
                box(x,.922,.127,.005,.06,.005,black,0,0,.6);
            }
            cable([[-.46,1.18,.17],[-.35,1.013,.17],[.105,1.013,.17],[.235,1.18,.17]],.006,black);
            for(let i=0;i<4;i++) box(.477,.796+.047*i,.05,.26,.046,.175,i===3?rust:dark);
            tag(.477,.936,.14,.226,.042,6);
            break;
        case 2:
            cabinet(1.21,1.94,.52,pine);
            for(let i=-1;i<=1;i++){
                const x=i*.397;
                box(x,1.008,.273,.383,1.80,.029,i===0?0x566458:pine);
                vents(x,1.647,.289,.212,5); vents(x,.205,.289,.212,4);
                tag(x,1.48,.291,.204,.068,i+14);
                box(x-.126,1.033,.314,.029,.177,.058,edge);
                cyl(x-.126,.909,.315,.025,.046,brass,half);
            }
            break;
        case 3:
            cabinet(1.06,1.94,.76,rust);
            box(-.108,1.232,.39,.755,1.089,.035,black);
            tag(0,1.847,.385,.83,.12,2);
            for(let row=0;row<4;row++){
                const y=.735+row*.257;
                box(-.106,y,.424,.733,.02,.118,metal);
                for(let j=0;j<6;j++){
                    const x=-.404+j*.118;
                    if((row*3+j)%7===0) continue;
                    cyl(x,y+.102,.423,.044,.184,[rust,teal,brass][(j+row)%3]);
                    cyl(x,y+.193,.423,.045,.009,edge);
                    cyl(x,y+.109,.423,.045,.04,cream);
                }
            }
            box(.394,1.19,.4,.165,.77,.041,dark);
            for(let j=0;j<7;j++) box(.394,1.46-j*.075,.429,.102,.044,.02,j===3?brass:metal);
            box(-.1,.4,.385,.644,.206,.016,black);
            tag(-.1,1.137,.485,.591,.141,3,-.105);
            break;
        case 4:
            for(const x of [-.65,.65]) {
                for(const z of [-.24,.24]) box(x,.2,z,.052,.4,.05,wood);
                box(x,.523,0,.086,.32,.61,wood);
                box(x,.689,0,.1,.034,.64,edge);
            }
            box(0,.385,0,1.29,.12,.62,wood);
            for(const x of [-.30,.30]){
                box(x,.497,0,.585,.127,.563,cloth);
                box(x,.753,-.249,.585,.554,.133,cloth,-.13);
                box(x,.514,.284,.58,.009,.008,edge);
                for(const u of [-.135,.135]) cyl(x+u,.80,-.177,.016,.018,wood,half);
            }
            box(.28,.587,.04,.35,.062,.245,dark,0,-.21);
            box(.28,.621,.04,.326,.009,.224,cream,0,-.21);
            tag(0,.382,.314,.23,.059,0);
            break;
        case 5:
            wheels();
            for(const y of [.22,.90]) box(0,y,0,.97,.049,.566,metal);
            for(const x of [-.433,.433]) for(const z of [-.242,.242]) cyl(x,.64,z,.023,.87,metal);
            cyl(.433,1.071,0,.027,.53,dark,half);
            box(-.22,.514,0,.451,.542,.45,brass);
            tag(-.22,.533,.228,.328,.134,8);
            for(let i=0;i<5;i++) box(.238,.27+i*.053,0,.33,.052,.41,i%2?cream:edge);
            for(let i=0;i<3;i++) {
                const x=i*.185-.32;
                cyl(x,1.04,0,.073,.23,[teal,edge,rust][i]);
                cyl(x,1.177,0,.034,.06,dark);
                box(x+.02,1.214,0,.13,.022,.051,cream);
            }
            break;
        case 6:
            cabinet(.86,1.992,.65,dark);
            for(const x of [-.38,.38]) box(x,1.024,.346,.036,1.836,.045,metal);
            for(let i=0;i<11;i++) {
                const y=.208+i*.157;
                box(0,y,.341,.69,.135,.048,i%2?metal:0x545850);
                vents(-.139,y-.034,.37,.32,3);
                for(let j=0;j<4;j++) cyl(.128+j*.051,y,.374,.013,.022,(i+j)%5?pine:brass,half);
            }
            tag(0,1.911,.33,.403,.089,12);
            for(let i=0;i<3;i++) cable([[.27,i*.157+1.46,.384],[.34,.832,.468+i*.024],[.25,.474,.417],[-.15,.523+i*.157,.371]],.009,i===1?rust:black);
            break;
        case 7:
            for(const x of [-.692,.692]) for(const z of [-.23,.23]) box(x,.941,z,.037,1.882,.04,metal);
            for(let r=0;r<5;r++) {
                const y=.115+r*.437;
                box(0,y,0,1.44,.035,.529,metal);
                if(r===4) break;
                for(let j=-1;j<=1;j++){
                    if(r===1 && j===0) continue;
                    const x=j*.45;
                    box(x,y+.177,0,.398,.315,.43,r===2?cloth:0x97774e);
                    box(x,y+.335,0,.414,.049,.45,cream);
                    box(x,y+.273,.218,.134,.039,.009,black);
                    tag(x,y+.15,.22,.323,.12,(r+j+1)%2?5:7);
                }
            }
            break;
        case 8:
            box(0,.052,0,1.033,.104,.58,metal);
            for(const x of [-.248,.248]){
                cyl(x,.733,0,.215,1.276,pine);
                for(const y of [.172,.644,1.256,1.363]) cyl(x,y,0,.225,.043,metal);
                cyl(x,1.433,0,.069,.139,brass);
                cyl(x,1.49,.081,.082,.055,black,half);
                cyl(x,1.49,.113,.067,.012,cream,half);
                box(x,1.49,.124,.007,.107,.007,rust,0,0,x*3);
                tag(x,.938,.217,.298,.122,13);
            }
            cable([[-.248,1.49,0],[-.248,1.711,0],[.248,1.711,0],[.248,1.49,0]],.025,brass);
            break;
        case 9:
            cabinet(1.27,.856,.661,wood);
            for(const x of [-.30,.30]){
                box(x,.473,.343,.576,.672,.028,cloth);
                box(x*.34,.681,.378,.134,.023,.047,edge);
            }
            box(-.18,1.161,-.104,.55,.59,.338,dark);
            box(-.18,1.371,.093,.546,.171,.155,metal);
            tag(-.18,1.384,.175,.333,.084,9);
            box(-.18,.892,.11,.52,.05,.272,black);
            cyl(-.18,1.027,.143,.119,.218,0x412d21);
            cyl(-.18,1.144,.143,.123,.019,black);
            cable([[-.07,1.121,.143],[.008,1.09,.143],[.008,.996,.143],[-.07,.979,.143]]);
            for(let i=0;i<6;i++) cyl(.324,.953+i*.032,.06,.064,.142,cream);
            break;
        case 10:
            wheels();
            box(0,.243,0,1.048,.076,.55,metal);
            for(const z of [-.263,.263]) {
                cable([[-.498,.23,z],[-.497,.789,z],[-.402,.883,z],[.403,.883,z],[.497,.789,z],[.498,.23,z]],.025,brass);
            }
            box(0,.778,0,.846,.145,.463,rust);
            cyl(.23,.867,.035,.053,.042,black);
            box(.184,.49,0,.428,.397,.396,dark);
            cyl(-.215,.498,.043,.203,.435,metal,half);
            cyl(-.215,.498,.264,.155,.024,dark,half);
            cyl(-.215,.498,.28,.067,.023,brass,half);
            tag(.182,.489,.205,.356,.13,4);
            vents(.186,.607,.2,.306,3);
            break;
        case 11:
            cabinet(1.24,1.63,.357,metal);
            box(0,1.063,.193,1.123,.956,.045,dark);
            for(let row=0;row<4;row++) for(let col=0;col<9;col++){
                const x=(col-4)*.117,y=.704+row*.214;
                cyl(x,y,.234,.033,.038,brass,half);
                cyl(x,y,.255,.021,.007,black,half);
                box(x,y+.078,.226,.084,.027,.014,cream);
            }
            for(let i=0;i<4;i++) cable([[(i-4)*.117,1.346,.253],[-.402+i*.142,.691,.366],[.118+i*.08,.44,.375],[i*.117,.918,.253]],.011,[rust,brass,teal,black][i]);
            tag(-.325,.343,.185,.445,.169,11);
            vents(.261,.242,.182,.423,7);
            break;
        case 12: {
            // Floor disc gramophone: wood cabinet, shellac record, tonearm and flared brass horn.
            const shellac=0x16140f, labelRed=0x9c3b26, brassHi=0xe0b360, woodDeep=0x5b3a21;
            const disc=(x,y,z,r,h,m,seg=28,rx=0,ry=0,rz=0)=>part(new THREE.CylinderGeometry(1,1,1,seg),x,y,z,r,h,r,m,rx,ry,rz);
            for (const fx of [-.28,.28]) for (const fz of [-.20,.20]) {
                box(fx,.045,fz,.11,.09,.11,0x3f2917);
                box(fx,.096,fz,.118,.018,.118,brass);
            }
            box(0,.135,0,.70,.07,.56,dark);
            box(0,.168,0,.706,.012,.566,brass);
            box(0,.48,0,.64,.62,.50,wood);
            for (const fx of [-.305,.305]) for (const fz of [-.225,.225]) {
                box(fx,.48,fz,.05,.615,.05,woodDeep);
                box(fx,.195,fz,.056,.026,.056,brass);
                box(fx,.765,fz,.056,.026,.056,brass);
            }
            box(0,.48,.252,.52,.49,.012,woodDeep);
            box(0,.48,.261,.45,.40,.010,0x6b4528);
            box(0,.33,.271,.36,.17,.012,brass);
            box(0,.33,.280,.32,.132,.008,black);
            for (let i=0;i<5;i++) box(0,.282+i*.024,.286,.30,.009,.006,brass);
            box(0,.565,.270,.34,.075,.012,brass);
            tag(0,.565,.280,.31,.056,16);
            box(0,.472,.270,.17,.056,.012,0x8f6a3a);
            tag(0,.472,.280,.152,.044,17);
            for (const kx of [-.235,.235]) {
                disc(kx,.30,.275,.036,.034,brass,16,half);
                disc(kx,.30,.297,.020,.012,black,14,half);
            }
            box(0,.803,0,.69,.028,.55,0x8c6a3c);
            box(0,.828,0,.64,.028,.50,woodDeep);
            const px=-.095, pz=.02;
            disc(px,.853,pz,.212,.024,brass,32);
            disc(px,.871,pz,.196,.012,shellac,32);
            disc(px,.878,pz,.062,.004,labelRed,24);
            part(new THREE.TorusGeometry(.064,.003,5,24),px,.8805,pz,1,1,1,brass,half);
            for (const gr of [.105,.14,.172]) part(new THREE.TorusGeometry(gr,.0022,4,28),px,.8775,pz,1,1,1,0x34312a,half);
            disc(px,.897,pz,.012,.036,brass,12);
            disc(.205,.858,-.14,.048,.026,brass,18);
            disc(.205,.878,-.14,.024,.014,black,12);
            cable([[.205,.875,-.14],[.225,.935,-.115],[.195,.965,-.04],[.11,.955,.01],[.04,.925,.045]],.0125,brass);
            disc(.035,.905,.05,.056,.052,brass,18,half);
            disc(.035,.905,.080,.030,.014,black,14,half);
            cable([[.035,.855,.058],[.012,.870,.05],[-.008,.878,.035]],.005,black);
            // Horn stand, elbow coupling and flared two-stage bell.
            box(0,.849,-.155,.17,.018,.15,brass);
            disc(0,.885,-.155,.036,.07,brass,14);
            cable([[.17,.84,-.15],[.13,.888,-.156],[.06,.902,-.162],[.005,.912,-.166]],.024,brass);
            const tilt=.84, ct=Math.cos(tilt), st=Math.sin(tilt);
            const hy=1.075, hz=.02;
            const hp=(s)=>[hy+ct*s,hz+st*s];
            const segA=hp(-.11), segB=hp(.14), joint=hp(.03), bead1=hp(.115), mouth=hp(.25), inner=hp(.256);
            part(new THREE.CylinderGeometry(.19,.058,.28,24,1,false),0,segA[0],segA[1],1,1,1,brass,tilt);
            part(new THREE.CylinderGeometry(.30,.185,.22,26,1,false),0,segB[0],segB[1],1,1,1,brassHi,tilt);
            part(new THREE.TorusGeometry(.196,.012,6,26),0,joint[0],joint[1],1,1,1,brass,tilt-half);
            part(new THREE.TorusGeometry(.234,.009,6,26),0,bead1[0],bead1[1],1,1,1,brass,tilt-half);
            part(new THREE.TorusGeometry(.306,.022,7,28),0,mouth[0],mouth[1],1,1,1,brassHi,tilt-half);
            part(new THREE.CircleGeometry(.268,26),0,inner[0],inner[1],1,1,1,0x0e0a06,tilt-half);
            // Brass winding crank on the right side.
            disc(.345,.44,-.02,.05,.042,brass,16,0,0,half);
            disc(.395,.44,-.02,.015,.08,brass,10,0,0,half);
            box(.44,.395,-.02,.022,.11,.024,brass);
            box(.44,.345,-.075,.02,.02,.13,brass);
            disc(.47,.345,-.075,.027,.07,black,14,0,0,half);
            break;
        }
        case 13: {
            // Upright Victrola-style phonograph with louvered double doors and raised lid.
            const shellac=0x16140f, labelRed=0x9c3b26, woodDeep=0x57371f, woodPanel=0x6a4426, slatWood=0x7d5531;
            const disc=(x,y,z,r,h,m,seg=26,rx=0,ry=0,rz=0)=>part(new THREE.CylinderGeometry(1,1,1,seg),x,y,z,r,h,r,m,rx,ry,rz);
            for (const fx of [-.40,.40]) for (const fz of [-.22,.22]) box(fx,.03,fz,.11,.06,.11,0x34231a);
            box(0,.10,0,.90,.10,.54,dark);
            box(0,.158,0,.906,.016,.546,brass);
            box(0,.57,0,.86,.82,.50,wood);
            for (const fx of [-.415,.415]) for (const fz of [-.235,.235]) {
                box(fx,.57,fz,.052,.82,.052,woodDeep);
                box(fx,.19,fz,.058,.026,.058,brass);
                box(fx,.955,fz,.058,.026,.058,brass);
            }
            for (const side of [-1,1]) {
                const dx=side*.205;
                box(dx,.57,.263,.392,.80,.03,woodPanel);
                box(dx,.57,.282,.28,.60,.012,dark);
                for (let i=0;i<11;i++) box(dx,.315+i*.051,.293,.274,.017,.03,slatWood,.6);
                for (const hy of [.28,.57,.86]) box(side*.415,hy,.270,.036,.075,.022,brass);
                box(side*.068,.60,.283,.046,.115,.012,brass);
                disc(side*.068,.625,.300,.022,.036,brass,14,half);
                disc(side*.068,.625,.322,.014,.014,black,12,half);
            }
            box(0,.57,.284,.016,.82,.012,brass);
            box(0,.985,0,.90,.04,.54,0x8a6a3c);
            box(0,1.008,0,.88,.028,.50,woodDeep);
            const dk=1.022;
            disc(0,dk+.012,0,.238,.024,brass,32);
            disc(0,dk+.032,0,.218,.012,shellac,32);
            disc(0,dk+.041,0,.064,.004,labelRed,24);
            for (const gr of [.10,.14,.178]) part(new THREE.TorusGeometry(gr,.0022,4,28),0,dk+.0385,0,1,1,1,0x34312a,half);
            part(new THREE.TorusGeometry(.066,.003,5,24),0,dk+.0435,0,1,1,1,brass,half);
            disc(0,dk+.058,0,.012,.04,brass,12);
            disc(.305,dk+.012,.17,.046,.026,brass,18);
            disc(.305,dk+.046,.17,.014,.05,brass,10);
            cable([[.305,dk+.07,.17],[.325,dk+.15,.135],[.26,dk+.19,.04],[.16,dk+.15,-.02]],.014,brass);
            disc(.15,dk+.11,-.02,.062,.05,brass,18,half);
            disc(.15,dk+.11,.008,.032,.014,black,14,half);
            cable([[.15,dk+.052,-.02],[.142,dk+.046,-.028],[.132,dk+.040,-.032]],.005,black);
            // Raised lid with inner panel, brass plaque and maker's label.
            const lidAngle=-1.65, cL=Math.cos(lidAngle), sL=Math.sin(lidAngle);
            const hingeY=1.008, hingeZ=-.245, lidLen=.50;
            const lcy=hingeY-sL*(lidLen*.5), lcz=hingeZ+cL*(lidLen*.5);
            box(0,lcy,lcz,.86,.04,lidLen,woodPanel,lidAngle);
            const nY=-cL, nZ=-sL;
            box(0,lcy+nY*.024,lcz+nZ*.024,.78,.014,.42,woodDeep,lidAngle);
            box(0,lcy+nY*.036,lcz+nZ*.036,.44,.014,.135,brass,lidAngle);
            part(plane,0,lcy+nY*.047,lcz+nZ*.047,.40,.105,1,cream,lidAngle+half,0,0,16);
            for (const hx of [-.30,.30]) box(hx,hingeY+.008,hingeZ,.09,.036,.034,brass);
            cable([[.32,1.012,-.24],[.345,1.10,-.258],[.35,1.20,-.272]],.011,brass);
            // Brass winding crank on the right side.
            disc(.446,.62,-.04,.052,.036,brass,16,0,0,half);
            disc(.478,.62,-.04,.015,.04,brass,10,0,0,half);
            box(.496,.575,-.04,.022,.11,.024,brass);
            box(.496,.525,-.08,.02,.02,.10,brass);
            disc(.525,.525,-.085,.027,.06,black,14,0,0,half);
            break;
        }
        case 14: {
            // Library card-catalog cabinet: 4 x 4 drawers with brass pulls and index cards.
            const oak=0x6b4528, oakDeep=0x4c3120, oakLight=0x7a5230;
            const disc=(x,y,z,r,h,m,seg=16,rx=0,ry=0,rz=0)=>part(new THREE.CylinderGeometry(1,1,1,seg),x,y,z,r,h,r,m,rx,ry,rz);
            for (const fx of [-.44,.44]) for (const fz of [-.17,.17]) box(fx,.03,fz,.09,.06,.09,0x33241a);
            box(0,.10,0,1.08,.10,.48,oakDeep);
            box(0,.156,0,1.086,.014,.486,brass);
            box(0,.73,0,1.04,1.14,.44,oak);
            for (const sx of [-.523,.523]) box(sx,.73,0,.008,.88,.30,0x5c3c24);
            // Frieze and title plaque.
            box(0,1.19,.226,1.0,.13,.02,oakDeep);
            box(0,1.19,.240,.54,.086,.012,brass);
            tag(0,1.19,.252,.50,.066,18);
            // 4 x 4 drawer grid.
            const cardIdx=[29,30,31,26,27,29,30,31,21,26,5,7,14,0,9,15];
            for (let row=0;row<4;row++) for (let col=0;col<4;col++) {
                const dx=(col-1.5)*.247, dy=.295+row*.236;
                box(dx,dy,.234,.225,.212,.028,oakLight);
                box(dx,dy,.2505,.196,.184,.005,0x654124);
                box(dx,dy+.048,.258,.142,.072,.010,brass);
                tag(dx,dy+.048,.267,.126,.056,cardIdx[row*4+col]);
                disc(dx,dy-.048,.256,.030,.024,brass,16,half);
                disc(dx,dy-.048,.272,.017,.010,0x2a2318,12,half);
            }
            // Cornice.
            box(0,1.325,0,1.10,.055,.50,0x55361f);
            box(0,1.362,0,1.06,.024,.46,0x64421f);
            break;
        }
        case 15: {
            // Floor photocopier with document feeder, tilted console and paper drawers.
            const beige=0xb3a88c, beigeHi=0xc2b79a, charcoal=0x3a3d3a, paperA=0xd8d1b8, paperB=0xcfc7ab;
            for (const fx of [-.42,.42]) for (const fz of [-.25,.24]) box(fx,.02,fz,.10,.04,.10,black);
            box(0,.06,0,.98,.09,.64,0x2d302d);
            box(0,.385,-.02,.94,.57,.60,beige);
            box(0,.672,-.02,.95,.018,.61,charcoal);
            // Three paper drawers.
            for (let i=0;i<3;i++) {
                const ty=.185+i*.175;
                box(-.10,ty,.287,.64,.15,.032,charcoal);
                box(-.10,ty+.040,.307,.40,.028,.014,0x1e211e);
                box(-.10,ty+.040,.315,.34,.012,.008,0xb7b09a);
                box(.155,ty,.3025,.052,.028,.008,paperA);
            }
            vents(.355,.20,.285,.16,14);
            part(plane,.4735,.50,-.03,.20,.066,1,cream,0,half,0,20);
            // Output cavity, tray and printed sheets.
            box(0,.745,.272,.84,.16,.022,0x1b1e1b);
            box(0,.675,.33,.74,.022,.20,0x444843);
            box(0,.692,.428,.74,.034,.020,0x2f322f);
            box(-.02,.690,.325,.44,.007,.22,paperA,0,.035);
            box(.03,.697,.325,.44,.007,.22,paperB,0,-.05);
            box(-.01,.704,.33,.42,.007,.21,0xded7be,0,.012);
            // Upper scanner body with label plaques.
            box(0,.925,0,.96,.20,.60,beige);
            box(0,.834,0,.972,.020,.612,charcoal);
            box(-.31,.93,.298,.27,.072,.008,0x9b9178);
            tag(-.31,.93,.304,.24,.056,19);
            // Angled control console.
            const cy0=1.043, cz0=.225, tilt=.5, st=Math.sin(tilt), ct=Math.cos(tilt);
            box(0,cy0,cz0,.88,.04,.21,charcoal,tilt);
            const pb=(lx,ld,out,w,h2,d2,color)=>box(lx,cy0-st*ld+ct*out,cz0+ct*ld+st*out,w,h2,d2,color,tilt);
            const pt=(lx,ld,out,w,h2,tile)=>part(plane,lx,cy0-st*ld+ct*out,cz0+ct*ld+st*out,w,h2,1,cream,tilt-half,0,0,tile);
            pb(-.25,0,.024,.22,.014,.085,0x1e211e);
            pb(-.25,0,.030,.18,.008,.062,0x2b6f4c);
            pt(-.25,0,.037,.155,.040,28);
            for (let r=0;r<2;r++) for (let c2=0;c2<5;c2++)
                pb(.02+c2*.063,-.035+r*.055,.026,.046,.016,.034,(r===0&&c2===4)?0xc98f3a:(c2%2?0x8d9482:0xa9af9c));
            pb(.335,.025,.028,.075,.022,.058,0x4fa86a);
            pb(.335,-.045,.024,.036,.016,.036,0xd6a13e);
            // Automatic document feeder on top.
            box(-.05,1.03,-.04,.84,.04,.50,charcoal);
            box(-.05,1.09,-.06,.80,.08,.44,beigeHi);
            box(-.05,1.066,-.06,.815,.014,.455,0x9c9279);
            box(-.05,1.172,-.165,.58,.026,.26,0x363936,.24);
            box(-.05,1.194,-.165,.40,.022,.22,paperA,.24);
            box(-.05,1.206,-.175,.30,.010,.16,paperB,.20);
            // Power cable curling to the floor.
            cable([[.38,.22,-.30],[.445,.14,-.335],[.49,.035,-.30],[.515,.016,-.18],[.49,.014,-.04],[.53,.014,.10]],.013,black);
            break;
        }
        case 16: {
            // Three-seat lobby sofa in faded olive fabric with cushions, folder and newspaper.
            const fabric=0x45401f, fabricHi=0x544d25, fabricDeep=0x322e16, piping=0x84764a, footWood=0x241810;
            const disc=(x,y,z,r,h,m,seg=20,rx=0,ry=0,rz=0)=>part(new THREE.CylinderGeometry(1,1,1,seg),x,y,z,r,h,r,m,rx,ry,rz);
            for (const fx of [-.62,.62]) for (const fz of [-.26,.26]) box(fx,.075,fz,.075,.15,.075,footWood);
            box(0,.225,0,1.42,.15,.66,fabricDeep);
            // Arms with rolled tops.
            for (const sx of [-.675,.675]) {
                box(sx,.47,0,.15,.48,.68,fabricDeep);
                disc(sx,.70,0,.088,.68,fabricHi,20,half);
                disc(sx,.70,.345,.092,.022,fabricDeep,20,half);
            }
            // Back frame and top rail.
            box(0,.52,-.30,1.42,.64,.13,fabricDeep);
            disc(0,.775,-.315,.085,1.42,fabricHi,20,0,0,half);
            // Two wide seat cushions with domed tops and front rolls.
            for (const sx of [-.305,.305]) {
                box(sx,.375,.03,.59,.16,.58,fabric);
                box(sx,.443,.025,.555,.036,.53,fabricHi);
                disc(sx,.372,.322,.078,.585,fabric,18,0,0,half);
            }
            box(0,.26,.334,1.20,.012,.012,piping);
            // Three leaning back cushions with bolster rolls.
            for (const sx of [-.39,0,.39]) {
                box(sx,.585,-.225,.378,.42,.13,fabric,-.14);
                disc(sx,.775,-.205,.058,.372,fabricHi,18,0,0,half);
            }
            // Manila folder with memo on the left seat.
            box(-.305,.472,.09,.21,.020,.285,0xa8955a,0,.22);
            box(-.305,.4855,.095,.19,.008,.26,0xd6cfb4,0,.22);
            box(-.305,.493,.09,.21,.008,.285,0xb7a468,0,.22);
            box(-.315,.4995,.10,.135,.005,.10,0xe2dcc4,0,.10);
            box(-.315,.503,.10,.10,.002,.014,0x54544c,0,.10);
            // Folded newspaper on the right seat.
            box(.305,.472,.055,.24,.018,.30,0xd2ccb4,0,-.18);
            box(.30,.485,.035,.205,.012,.26,0xdcd6be,0,-.06);
            box(.30,.4925,.05,.17,.004,.028,0x4c4c45,0,-.06);
            box(.30,.4925,.085,.13,.004,.010,0x6a6a60,0,-.06);
            break;
        }
        case 17: {
            // Tall archive bookcase packed with binders, boxes and index cards.
            const frame=0x5b3c23, shelfWood=0x6b4729, backWood=0x3c2a1b, boxOlive=0x7a7152;
            box(0,.05,0,1.22,.10,.40,0x3d2919);
            for (const sx of [-.595,.595]) box(sx,.99,0,.06,1.80,.40,frame);
            box(0,.99,-.185,1.14,1.80,.025,backWood);
            for (const y of [.13,.49,.85,1.21,1.57,1.86]) box(0,y,0,1.13,.04,.38,shelfWood);
            for (const sx of [-.631,.631]) box(sx,.99,0,.008,1.55,.28,0x503620);
            box(0,1.90,0,1.28,.055,.44,0x4e3320);
            box(0,1.945,0,1.22,.03,.40,0x5d3e24);
            box(0,1.90,.228,.46,.062,.012,brass);
            tag(0,1.90,.240,.42,.048,21);
            const placeRow=(fy,items,startX,gap)=>{
                let cx=startX;
                for (const [w,h,color,tile] of items) {
                    box(cx+w/2,fy+h/2,0,w,h,.265,color);
                    if (tile>=0) tag(cx+w/2,fy+h*.68,.1365,Math.min(w*.72,.07),.056,tile);
                    cx+=w+gap;
                }
                return cx-gap;
            };
            const lean=(cx,fy,color,tile)=>{
                const rz=.27, w=.07, h=.27;
                const cy=fy+(h*.5)*Math.cos(rz)+(w*.5)*Math.sin(rz);
                box(cx,cy,0,w,h,.265,color,0,0,rz);
                part(plane,cx-.055*Math.sin(rz),cy+.055*Math.cos(rz),.137,.05,.058,1,cream,0,0,rz,tile);
            };
            // Row 0: archive box plus thick binders.
            box(-.31,.28,0,.46,.27,.30,boxOlive);
            box(-.31,.43,0,.48,.028,.32,0x948a6c);
            box(-.31,.215,.152,.11,.024,.006,0x2a251c);
            tag(-.31,.28,.157,.23,.08,5);
            placeRow(.15,[[.10,.275,rust,21],[.095,.29,pine,12],[.105,.27,dark,11],[.09,.285,cloth,0],[.11,.28,teal,9],[.065,.26,cream,14]],-.065,.012);
            // Row 1: binders, a leaning binder and a small archive box.
            const r1=placeRow(.51,[[.075,.27,rust,5],[.065,.28,pine,14],[.085,.26,cream,1],[.07,.29,dark,12],
                [.08,.27,0x2f4c63,7],[.065,.25,0x8a5a2c,15],[.075,.28,teal,9],[.07,.24,cloth,0],
                [.085,.29,0x4f5f45,21],[.065,.26,rust,11]],-.555,.010);
            lean(r1+.0697,.51,0x9b5b2e,6);
            // Box sits clear of the leaning binder (which ends at r1+.1394), inside the right frame.
            box(r1+.210,.63,0,.13,.24,.26,0x5a5340);
            tag(r1+.210,.645,.1365,.10,.052,1);
            // Row 2: box, binders, another leaning binder and slim end binders.
            box(-.43,.87+.13,0,.22,.29,.28,0x857a5a);
            box(-.43,.87+.297,0,.235,.028,.30,0x9c9070);
            tag(-.43,.87+.15,.144,.15,.07,27);
            const r2=placeRow(.87,[[.07,.28,pine,9],[.08,.26,cream,1],[.065,.29,rust,5],[.075,.25,teal,14],
                [.085,.28,dark,12],[.07,.27,0x8a5a2c,15]],-.30,.010);
            lean(r2+.0697,.87,0x8f4b2a,6);
            // End binders start after the leaning binder's full width (2 x .0697) + gap.
            placeRow(.87,[[.06,.26,cloth,0],[.068,.28,pine,21],[.06,.25,rust,7]],r2+.1394+.011,.010);
            // Row 3: tall binders and a stack of flat albums.
            placeRow(1.23,[[.085,.29,rust,5],[.07,.28,pine,14],[.075,.29,0x2f4c63,7],[.09,.285,cream,1],
                [.065,.29,dark,12],[.08,.275,teal,9],[.07,.29,0x8a5a2c,15],[.075,.28,0x4f5f45,21],
                [.085,.285,cloth,0]],-.555,.009);
            box(.40,1.23+.0325,0,.25,.065,.22,pine);
            box(.398,1.23+.0925,0,.24,.055,.21,rust);
            box(.40,1.23+.1425,0,.22,.045,.20,0x8a5a2c);
            box(.40,1.23+.035,.1135,.10,.022,.007,cream);
            box(.398,1.23+.092,.108,.09,.020,.007,cream);
            // Row 4: shorter books and a small pair of stacked albums.
            placeRow(1.59,[[.07,.22,teal,9],[.08,.21,pine,14],[.06,.23,rust,5],[.075,.20,cream,1],
                [.085,.22,0x2f4c63,7],[.07,.195,dark,12],[.065,.225,0x8a5a2c,15],[.08,.21,cloth,0],
                [.06,.20,0x4f5f45,21],[.075,.22,rust,11],[.07,.21,teal,14]],-.555,.009);
            box(.45,1.59+.045,0,.19,.09,.20,teal);
            box(.45,1.59+.1175,0,.17,.055,.18,cream);
            box(.45,1.59+.045,.1035,.08,.024,.007,cream);
            box(.45,1.59+.118,.0935,.07,.02,.007,dark);
            break;
        }
        case 18: {
            // Pedestal payphone kiosk with chrome rotary phone, writing shelf and directory.
            const lam=0x6a4a2d, lamDeep=0x4c3421, lamPanel=0x5b3d25, chrome=0xb4b9b1, phoneBlack=0x0b0d0c;
            const disc=(x,y,z,r,h,m,seg=18,rx=0,ry=0,rz=0)=>part(new THREE.CylinderGeometry(1,1,1,seg),x,y,z,r,h,r,m,rx,ry,rz);
            box(0,.05,0,.68,.10,.46,0x33261b);
            box(0,.106,0,.69,.014,.47,0x8a6c3c);
            // Lower cabinet with recessed panel and lock plate.
            box(0,.40,0,.56,.60,.40,lam);
            box(0,.39,.202,.44,.46,.012,lamPanel);
            box(0,.39,.210,.37,.39,.010,lam);
            box(.20,.45,.213,.05,.075,.010,brass);
            // Writing shelf.
            box(0,.735,.03,.72,.045,.46,lamDeep);
            box(0,.735,.262,.72,.020,.010,brass);
            for (const sx of [-.355,.355]) box(sx,.735,.262,.018,.047,.014,brass);
            // Alcove backboard and cheeks.
            box(0,1.10,-.13,.60,.70,.10,0x63442a);
            for (const sx of [-.285,.285]) box(sx,1.10,-.04,.05,.68,.28,lamPanel);
            // Header and top cap.
            box(0,1.505,-.03,.66,.17,.36,lamDeep);
            box(0,1.505,.156,.50,.095,.012,brass);
            tag(0,1.505,.170,.46,.072,22);
            box(0,1.602,-.03,.70,.026,.40,lam);
            // Chrome backplate and payphone body.
            box(0,1.14,-.068,.36,.52,.024,chrome);
            box(0,1.235,-.03,.30,.33,.072,phoneBlack);
            box(0,1.00,-.025,.30,.21,.075,0x101211);
            // Coin return cup and slot.
            box(-.085,.965,.020,.078,.052,.026,0xa9aea6);
            box(-.085,.965,.036,.05,.022,.006,black);
            // Coin slot plate and instruction card.
            box(.088,1.21,.010,.052,.105,.012,brass);
            box(.088,1.238,.018,.012,.05,.006,black);
            box(.088,1.18,.018,.02,.012,.006,black);
            box(-.085,1.325,.010,.115,.078,.010,brass);
            tag(-.085,1.325,.018,.102,.056,23);
            // Rotary dial with finger holes and stop (faces +Z).
            disc(0,1.225,.017,.088,.022,chrome,24,half);
            disc(0,1.225,.034,.07,.018,phoneBlack,24,half);
            for (let i=0;i<10;i++) {
                const a=i*Math.PI*2/10-.6;
                disc(Math.cos(a)*.047,1.225+Math.sin(a)*.047,.0445,.0115,.008,cream,10,half);
            }
            disc(0,1.225,.047,.020,.006,cream,14,half);
            box(.055,1.168,.048,.014,.038,.014,chrome);
            // Hook cradle and handset on the left (earpiece and mouthpiece cups face +Z).
            for (const hy of [1.305,1.13]) box(-.185,hy,.01,.075,.03,.06,chrome);
            box(-.225,1.215,.02,.048,.31,.055,phoneBlack);
            disc(-.225,1.365,.03,.062,.06,phoneBlack,18,half);
            disc(-.225,1.365,.066,.066,.02,0x272a27,18,half);
            disc(-.225,1.075,.035,.058,.06,phoneBlack,18,half);
            disc(-.225,1.075,.072,.052,.018,0x2b2e2b,18,half);
            for (let i=0;i<3;i++) box(-.245+i*.02,1.075,.084,.008,.024,.006,black);
            // Curled cord from handset to body.
            const cord=[];
            for (let i=0;i<=26;i++) {
                const t=i/26, a=t*Math.PI*5;
                cord.push([-.215+.155*t+Math.cos(a)*.034, 1.045-.11*t+.012*Math.sin(a), .04-.03*t+.034*Math.sin(a)]);
            }
            const cordPath=new THREE.CatmullRomCurve3(cord.map(p=>new THREE.Vector3(...p)));
            part(new THREE.TubeGeometry(cordPath,52,.0085,5,false),0,0,0,1,1,1,phoneBlack);
            // Phone directory and notepad on the writing shelf.
            box(-.18,.765,.04,.205,.016,.275,0x8f7d4d,0,.12);
            box(-.18,.778,.045,.19,.012,.258,0xd8d0b2,0,.12);
            box(-.18,.789,.04,.205,.010,.275,0xa8955f,0,.12);
            part(plane,-.18,.7955,.045,.16,.072,1,cream,-half,0,0,7);
            box(.205,.767,.06,.15,.020,.19,0xd2cab0,0,-.08);
            box(.205,.7795,.02,.13,.008,.028,0x5a5a50,0,-.08);
            // Brass side hook on the right cheek.
            disc(.317,1.36,-.02,.028,.018,brass,12,0,0,half);
            cable([[.325,1.36,-.02],[.36,1.355,-.02],[.388,1.365,-.02],[.392,1.392,-.02]],.012,brass);
            break;
        }
        case 19: {
            // Rolling AV cart with two CRT televisions, VCR, tapes and rabbit-ear antenna.
            const frameMetal=0x646961, frameDark=0x444842, shelfWood=0x4b3826, tvShell=0x1d201d,
                tvBezel=0x101210, screenA=0x1a2620, screenB=0x121b17, screenC=0x24362c;
            const disc=(x,y,z,r,h,m,seg=18,rx=0,ry=0,rz=0)=>part(new THREE.CylinderGeometry(1,1,1,seg),x,y,z,r,h,r,m,rx,ry,rz);
            // Casters.
            for (const wx of [-.38,.38]) for (const wz of [-.20,.20]) {
                disc(wx,.065,wz,.065,.04,black,16,0,0,half);
                disc(wx,.065,wz,.028,.046,frameMetal,12,0,0,half);
                box(wx,.115,wz,.062,.055,.06,frameDark);
                box(wx,.155,wz,.03,.04,.03,frameMetal);
            }
            // Three shelves with metal edging and corner posts.
            for (const sy of [.22,.68,1.16]) {
                box(0,sy,0,.86,.04,.50,shelfWood);
                box(0,sy,.252,.87,.046,.012,frameDark);
                box(0,sy,-.252,.87,.040,.010,frameDark);
            }
            for (const px of [-.40,.40]) for (const pz of [-.225,.225]) box(px,.78,pz,.035,1.16,.035,frameMetal);
            // Back cross braces and push handle.
            box(0,.70,-.246,.022,1.04,.020,0x555a52,0,0,.5);
            box(0,.70,-.246,.022,1.04,.020,0x555a52,0,0,-.5);
            for (const px of [-.40,.40]) box(px,1.40,-.225,.035,.085,.035,frameMetal);
            disc(0,1.445,-.225,.024,.875,frameMetal,14,0,0,half);
            // Larger CRT television on the middle shelf (surface y = .70).
            for (const fx of [-.2,.2]) for (const fz of [-.11,.13]) box(fx,.704,fz,.06,.018,.06,black);
            box(0,.92,.02,.60,.42,.38,tvShell);
            box(0,.92,.212,.56,.38,.018,tvBezel);
            box(-.055,.952,.224,.44,.30,.014,screenA);
            box(-.055,.952,.2325,.39,.255,.006,screenB);
            box(-.055,1.036,.2365,.34,.012,.004,screenC);
            box(-.055,.868,.2365,.34,.008,.004,screenC);
            box(-.055,.952,.2365,.008,.25,.004,screenC,0,0,.10);
            tag(-.055,.765,.2245,.15,.042,12);
            disc(.235,1.005,.226,.03,.028,0xc7c3ae,14,half);
            disc(.235,.935,.226,.03,.028,0xc7c3ae,14,half);
            box(.235,1.005,.2425,.018,.016,.006,black);
            box(.235,.935,.2425,.008,.042,.006,black);
            for (let i=0;i<4;i++) box(.235,.845+i*.013,.2245,.085,.008,.006,frameDark);
            // Smaller CRT on the top shelf (surface y = 1.18).
            for (const fx of [-.19,.11]) for (const fz of [-.09,.10]) box(fx,1.19,fz,.055,.018,.055,black);
            box(-.04,1.335,-.01,.42,.27,.32,tvShell);
            box(-.04,1.335,.152,.38,.23,.016,tvBezel);
            box(-.085,1.348,.162,.24,.165,.012,screenA);
            box(-.085,1.348,.1695,.205,.132,.006,screenB);
            box(-.085,1.400,.1735,.17,.008,.004,screenC);
            tag(-.085,1.245,.1625,.10,.028,25);
            disc(.108,1.385,.154,.024,.026,0xc7c3ae,12,half);
            disc(.108,1.325,.154,.024,.026,0xc7c3ae,12,half);
            box(.108,1.385,.169,.008,.018,.005,black,0,0,.4);
            box(.108,1.325,.169,.016,.008,.005,black);
            for (let i=0;i<3;i++) box(.108,1.258+i*.012,.162,.085,.007,.005,frameDark);
            // Rabbit-ear antenna.
            disc(.06,1.475,-.06,.045,.022,0x1f211f,14);
            box(-.036,1.632,-.06,.012,.36,.012,0xaeb2aa,0,0,.55);
            box(.1335,1.644,-.06,.012,.36,.012,0xaeb2aa,0,0,-.42);
            disc(-.130,1.792,-.06,.018,.026,0xaeb2aa,10);
            disc(.207,1.814,-.06,.018,.026,0xaeb2aa,10);
            // VCR and VHS tapes on the bottom shelf (surface y = .24).
            for (const fx of [-.16,.16]) for (const fz of [-.11,.12]) box(fx,.244,fz,.05,.012,.05,black);
            box(0,.30,.02,.42,.10,.32,0x242724);
            box(0,.30,.186,.40,.08,.014,0x1a1c1a);
            box(-.075,.302,.195,.19,.024,.006,black);
            box(.105,.312,.195,.085,.026,.006,0x2e6d52);
            for (let i=0;i<5;i++) box(-.16+i*.045,.272,.195,.034,.016,.006,0x8a8e86);
            disc(.155,.272,.195,.012,.008,0xd6a13e,10,half);
            box(.315,.256,.03,.19,.032,.105,0x2a2d2a,0,.18);
            box(.31,.288,.012,.19,.032,.105,0x353833,0,-.08);
            // Cream label on the rotated front face of the lower VHS cassette.
            box(.3248,.256,.0836,.075,.014,.004,0xd8d0b2,0,.18);
            // Power and signal cables routed behind the shelves.
            cable([[.16,.31,-.14],[.25,.38,-.26],[.27,.58,-.275],[.25,.74,-.275],[.20,.80,-.19]],.010,black);
            cable([[-.22,.86,-.17],[-.30,.80,-.245],[-.33,.62,-.265],[-.31,.38,-.265],[-.24,.26,-.22],[-.14,.25,-.16]],.012,black);
            break;
        }
        }
        const model=new THREE.Group();
        for(const b of [body,labels]){
            const geo=new THREE.BufferGeometry();
            geo.setAttribute('position',new THREE.Float32BufferAttribute(b.p,3));
            geo.setAttribute('normal',new THREE.Float32BufferAttribute(b.n,3));
            if(b===body) geo.setAttribute('color',new THREE.Float32BufferAttribute(b.c,3));
            else geo.setAttribute('uv',new THREE.Float32BufferAttribute(b.uv,2));
            geo.setIndex(b.idx);
            geo.computeBoundingBox();
            geo.computeBoundingSphere();
            geo.userData.roomProp=true;
            const mesh=new THREE.Mesh(geo,b===body?surface:print);
            model.add(mesh);
        }
        cube.dispose(); disk.dispose(); plane.dispose();
        const bounds=new THREE.Box3().setFromObject(model);
        const result={model, label:names[id], width:bounds.max.x-bounds.min.x,
            depth:bounds.max.z-bounds.min.z, centerZ:(bounds.min.z+bounds.max.z)*.5};
        cache.set(id,result);
        return result;
    }
    window.roomFurnishings = {
        names,
        create(id) {
            if(!surface) init();
            const data=design(id);
            return {...data,model:data.model.clone()};
        }
    };
})();
