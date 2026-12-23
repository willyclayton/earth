varying vec3 pos;
varying vec2 st;
uniform sampler2D dayMap,nightMap,heightMap,waterMap,cloudMap,tempMap,rainMap,radarMap,irMap,skinMap;
uniform vec3 sun;
uniform sampler2D localMap,skyCloud;
uniform vec3 localRect;
uniform float detail,art,night;
uniform vec4 radarBox;
uniform float daynight,lights,clouds,observed,heat,rain,time;
// Cloud from infrared: how much colder the cloud top is than the ground below.
float cloudAt(vec2 st){
 vec2 g=vec2(fract(st.x+.5)+.5/1440.,(st.y*720.+.5)/721.);
 float model=smoothstep(.15,1.,texture2D(cloudMap,g).r)*.75;
 float lat=(st.y-.5)*3.14159265;
 // The mosaic is a Mercator map between 72.7 N and S.
 float m=(log(tan(.78539816+lat*.5))+1.88599)/3.77133;
 if(observed<.5||m<=.001||m>=.999)return model;
 float raw=texture2D(irMap,vec2(st.x,m)).r*255.;
 float top=raw>=176.?418.-raw:330.-raw*.5;
 float skin=texture2D(skinMap,g).r*255./1.5+160.;
 float seen=smoothstep(5.,92.,skin-top);
 float gone=max(smoothstep(249.,253.,raw),smoothstep(66.,72.,abs(degrees(lat))));
 return mix(seen,model,gone);
}
vec3 ramp(float c){
 vec3 k=vec3(.36,.16,.55);
 k=mix(k,vec3(.16,.27,.75),smoothstep(-45.,-25.,c));
 k=mix(k,vec3(.18,.62,.93),smoothstep(-25.,-8.,c));
 k=mix(k,vec3(.62,.89,.93),smoothstep(-8.,1.,c));
 k=mix(k,vec3(.42,.78,.45),smoothstep(1.,11.,c));
 k=mix(k,vec3(.96,.85,.34),smoothstep(11.,21.,c));
 k=mix(k,vec3(.95,.48,.17),smoothstep(21.,31.,c));
 return mix(k,vec3(.70,.08,.12),smoothstep(31.,42.,c));
}
void main(){
 vec3 n=normalize(pos),v=normalize(cameraPosition-pos);
 float rim=1.-max(dot(n,v),0.);
 // NOAA grid: 1440x721, first sample at 90N 0E.
 vec2 g=vec2(fract(st.x+.5)+.5/1440.,(st.y*720.+.5)/721.);
 vec3 land=texture2D(dayMap,st).rgb;
 float sea=texture2D(waterMap,st).r;
 float h=texture2D(heightMap,st).r;
 vec3 ocean=vec3(.008,.055,.12)+vec3(.05,.22,.44)*land.b;
 vec3 col=mix(pow(land,vec3(1.13))*vec3(1.06,1.05,1.),ocean,sea);
 vec2 grad=vec2(h-texture2D(heightMap,st+vec2(.0005,0.)).r,h-texture2D(heightMap,st+vec2(0.,.001)).r);
 col*=clamp(1.+dot(grad,vec2(-2.,1.5)),.54,1.45);
 if(detail>0.){
   vec2 delta=st-localRect.xy;
   delta.x=fract(delta.x+.5)-.5;
   vec2 tileUV=.5+delta*vec2(1.,.5)*localRect.z;
   float edge=max(abs(tileUV.x-.5),abs(tileUV.y-.5));
   vec3 region=texture2D(localMap,tileUV).rgb;
   col=mix(col,region*1.09,detail*(1.-smoothstep(.4,.5,edge)));
 }
 float d=dot(n,sun);
 float day=mix(1.,smoothstep(-.10,.12,d),daynight);
 float power=mix(.62,pow(max(0.,d),.5),daynight);
 // Low sun stretches cloud shadows across the surface.
 vec3 east=normalize(vec3(n.z,0.,-n.x)+1e-5),nor=cross(n,east);
 vec2 toSun=vec2(dot(sun,east),dot(sun,nor));
 float cloud=clouds*cloudAt(st);
 // Colder tops are higher and thicker: brighter, and fully opaque sooner.
 float tall=cloud;cloud=smoothstep(.01,.42,cloud);
 float shade=clouds*smoothstep(.01,.42,cloudAt(st+toSun*vec2(.0022,.0034)));
 col*=1.-.55*shade*daynight*(1.-cloud);
 vec3 half3=normalize(sun+v);
 float glint=pow(max(dot(n,half3),0.),90.)*sea*(1.-cloud)*daynight;
 float relief=clamp(1.+(cloud-shade)*1.3,.62,1.35);
 col=mix(col,vec3(.93,.96,1.)*relief*(.66+.5*tall),cloud*.86);
 vec3 warm=mix(vec3(1.25,.62,.34),vec3(1.),smoothstep(-.02,.30,d));
 vec3 lit=col*(.16+power*1.02)*mix(vec3(1.),warm,daynight)+vec3(1.,.86,.62)*glint*.75;
 vec3 dark=col*vec3(.17,.23,.36)+vec3(.004,.009,.02);
 float city=max(0.,texture2D(nightMap,st).r-.063);
 lit=min(lit/(1.+.28*lit),.97);
 col=mix(dark,lit,day);
 vec3 lamps=vec3(1.,.66,.3)*(city*1.5+city*city*3.)*lights*(1.-day)*(1.-.6*cloud);
 if(art>0.){
   vec2 q=st+vec2(time*.00016,0.);
   float c=texture2D(skyCloud,q).r;
   float shadow=texture2D(skyCloud,q+vec2(-.0018,.002)).r;
   float fine=texture2D(skyCloud,q*1.7+vec2(0.,time*.00023)).r;
   float cover=clamp((c*1.23+fine*.09-.055)*.87,0.,1.)*(1.-detail);
   vec3 surface=mix(pow(land,vec3(1.13))*vec3(1.08,1.06,1.),ocean*1.18,sea);
   surface=mix(surface,col,detail);
   surface*=1.-shadow*.42*(1.-detail);
   surface+=vec3(1.,.87,.68)*pow(max(dot(reflect(-sun,n),v),0.),45.)*.52*sea;
   surface=mix(surface,vec3(.94,.97,1.)*(1.1+.45*(c-shadow)),cover);
   float daylit=smoothstep(-.16,.28,d);
   vec3 low=surface*vec3(.032,.052,.094)+vec3(.005,.011,.023);
   vec3 high=surface*(.21+pow(max(.0,d),.47)*.92)*mix(vec3(1.,.63,.4),vec3(1.),smoothstep(.0,.36,d));
   col=mix(low,high,daylit)+vec3(.012,.061,.13)*daylit;
   col+=vec3(.16,.37,.65)*pow(rim,4.)*max(0.,d+.35);
   lamps=vec3(1.,.665,.31)*city*4.6*lights*(1.-daylit)*(1.-.65*cover);
 }
 if(night>0.){
   col=dark*.64;
   lamps=vec3(1.,.65,.32)*city*4.*lights;
 }
 // Data colours keep their value on the night side so the legend stays true.
 float c=texture2D(tempMap,g).r*127.5-70.;
 float luma=dot(land,vec3(.3,.6,.1));
 col=mix(col,ramp(c)*(.72+.35*luma)*(1.-.10*sea),heat*.86);
 vec2 r=texture2D(rainMap,g).rg;
 float mm=r.r*r.r*30.;
 // Observed radar replaces the model wherever radar has coverage.
 vec2 rb=vec2((st.x*360.-180.-radarBox.x)/radarBox.z,1.-(radarBox.y-(st.y*180.-90.))/radarBox.w);
 if(rb.x>0.&&rb.x<1.&&rb.y>0.&&rb.y<1.){
 vec2 seen=texture2D(radarMap,rb).rg;
 mm=mix(mm,seen.r*seen.r*30.,step(.99,seen.g));
 }
 vec3 wet=mix(vec3(.15,.55,1.),vec3(.10,.95,.75),smoothstep(.5,2.5,mm));
 wet=mix(wet,vec3(1.,.85,.2),smoothstep(2.5,7.5,mm));
 wet=mix(wet,vec3(1.,.2,.25),smoothstep(7.5,20.,mm));
 wet=mix(wet,vec3(.93,.84,1.),smoothstep(.4,.6,r.g));
 wet*=.88+.12*sin(time*2.4+st.x*900.+st.y*700.);
 col=mix(col,wet,rain*smoothstep(.08,.35,mm)*.85);
 float glow=mix(1.,.16+.84*smoothstep(-.3,.4,d),daynight);
 col+=(vec3(.10,.32,.70)*pow(rim,2.8)+vec3(.3,.66,1.)*pow(rim,9.))*glow*.8;
 // Lamps go on last: they may glow, everything else stays below 1.
 gl_FragColor=vec4(min(col,.98)+lamps*(1.-.8*max(heat,0.)),1.);
}
