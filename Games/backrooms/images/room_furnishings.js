// Static room dressing. Bake small parts into a single indexed surface per design.
(function () {
    'use strict';
    const names = ['NIGHT SHIFT TERMINAL','TAPE TRANSFER DECK','STAFF LOCKERS','VENDING MACHINE',
        'WAITING BENCH','CLEANING TROLLEY','RELAY RACK','RECORDS SHELVES',
        'PRESSURE TANKS','COFFEE STATION','BACKUP GENERATOR','PATCH PANEL'];
    const cache = new Map();
    const dark = 0x252825, black = 0x111514, metal = 0x777b72, edge = 0xb2ae94;
    const cream = 0xbab18a, pine = 0x486255, wood = 0x775037, rust = 0xa34429;
    const brass = 0xd8a452, teal = 0x478582, cloth = 0x735338;
    let surface, print;
    function init() {
        surface = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.71, metalness:.18});
        const c = document.createElement('canvas');
        c.width=1024; c.height=512;
        const g = c.getContext('2d');
        const text = ['STAFF ONLY','UNIT 04','COLD DRINKS','OUT OF ORDER','DANGER   480 V','ARCHIVE  1987',
            'DO NOT ERASE','PROPERTY OF BLDG 6','WET FLOOR','SERVICE  02','OFFLINE','DO NOT OPEN',
            'MONITOR  B','PRESSURE','PERSONNEL','LINE   01'];
        text.forEach((line,i)=>{
            const x=(i%4)*256, y=Math.floor(i/4)*128;
            const tape=i===3 || i===6 || i===11;
            g.fillStyle=tape?'#b94829':i===10?'#172e26':'#d3bc80';
            g.fillRect(x,y,256,128);
            g.fillStyle=tape?'#ffe7b3':i===10?'#90d998':'#312c20';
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
                if(tile>=0) b.uv.push(((tile%4)+.02+.96*a.uv.getX(i))/4,(3-Math.floor(tile/4)+.02+.96*a.uv.getY(i))/4);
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
