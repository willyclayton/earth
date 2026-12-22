varying vec3 pos;
varying vec2 st;
uniform sampler2D dayMap,nightMap,cloudMap,heightMap,waterMap,depthMap;
uniform vec3 sun,luna;
uniform float air,clouds,lights,phase,season,cut,waterline,aurora,snow,green,depth,pressure,heat,eclipse,zones,smog,co2,ancient;
uniform int mode;
float grid(vec2 uv){
 vec2 g=abs(fract(uv-.5)-.5)/max(fwidth(uv),vec2(.00001));
 return 1.-min(min(g.x,g.y),1.);
}
// Schematic supercontinent. The shapes do not represent a dated reconstruction.
float continent(vec2 p,vec2 center,vec2 extent){
 return length((p-center)/extent);
}
void main(){
 vec3 n=normalize(pos),v=normalize(cameraPosition-pos);
 float nv=max(dot(n,v),0.),rim=1.-nv;
 if(cut>0. && n.x>.0 && n.z>0.)discard;
 vec2 p=st;
 vec3 land=texture2D(dayMap,p).rgb;
 float sea=texture2D(waterMap,p).r;
 float h=texture2D(heightMap,p).r;
 float bath=texture2D(depthMap,p).r;
 float city=texture2D(nightMap,p).r;
 float d=dot(n,sun);
 float day=smoothstep(-.16,.28,d);
 float power=pow(max(.0,d),.47);
 vec3 ocean=vec3(.008,.065,.145)+vec3(.06,.26,.52)*land.b+vec3(.0,.48,.5)*max(land.g-.24,0.);
 ocean=mix(ocean,vec3(.01,.09,.17)+vec3(.04,.52,.68)*pow(bath,2.),depth);
 if(waterline<0.)ocean=vec3(.54,.44,.33)*bath;
 if(waterline>0.)sea=max(sea,1.-smoothstep(.118,.14,h));
 vec3 col=mix(pow(land,vec3(1.13))*vec3(1.08,1.06,1.),ocean,sea);
 if(ancient>0.){
 vec2 a=(p-.5)*vec2(360.,180.);
 float coast=continent(a,vec2(10.,-5.),vec2(30.,37.));
 coast=min(coast,continent(a,vec2(-26.,-18.),vec2(20.,38.)));
 coast=min(coast,continent(a,vec2(-28.,29.),vec2(40.,21.)));
 coast=min(coast,continent(a,vec2(39.,45.),vec2(59.,24.)));
 coast=min(coast,continent(a,vec2(27.,-47.),vec2(52.,17.)));
 coast=min(coast,continent(a,vec2(65.,-28.),vec2(16.,13.)));
 float erosion=texture2D(cloudMap,p*1.4).r;
 float rocky=texture2D(heightMap,vec2(.76,.67)+.14*sin(a*.04)).r;
 sea=smoothstep(.991,1.,coast+.31*erosion-.07);
 col=mix(vec3(.32,.43,.19)+rocky*.45,vec3(.76,.54,.31),1.-smoothstep(.15,.84,coast));
 col=mix(col,vec3(.028,.14,.29)+.13*bath,sea);
 }
 float winter=abs(n.y)-season*n.y*.2;
 col=mix(col,vec3(.1,.55,.19),green*(1.-sea)*(1.-smoothstep(.3,.9,winter))*.57);
 col=mix(col,vec3(.93,.97,1.),snow*(1.-sea)*smoothstep(.62,.91,winter+h*.27));
 vec2 grad=vec2(h-texture2D(heightMap,p+vec2(.0005,0.)).r,h-texture2D(heightMap,p+vec2(0.,.001)).r);
 col*=clamp(1.+dot(grad,vec2(-2.,1.5)),.54,1.45);
 vec2 q=p+vec2(phase*.00016,0.);
 float c=texture2D(cloudMap,q).r;
 float shade=texture2D(cloudMap,q+vec2(-.0018,.002)).r;
 float fine=texture2D(cloudMap,q*1.7+vec2(0.,phase*.00023)).r;
 float cloud=clamp((c*1.23+fine*.09-.055)*clouds,0.,1.);
 col*=1.-shade*clouds*.49;
 float spec=pow(max(dot(reflect(-sun,n),v),0.),45.);
 col+=vec3(1.,.87,.68)*spec*.52*sea;
 col=mix(col,vec3(.94,.97,1.)*(1.1+.45*(c-shade)),cloud);
 vec3 dark=col*vec3(.032,.052,.094)+vec3(.005,.011,.023);
 vec3 emission=vec3(1.,.63,.24)*max(0.,city-.063)*3.72;
 if(mode==1 || mode==9){day=0.;power=0.;dark*=1.8;}
 if(mode==1)emission*=vec3(.52,1.3,3.);
 vec3 lit=col*(.21+power*.92)*mix(vec3(1.,.63,.4),vec3(1.),smoothstep(.0,.36,d));
 col=mix(dark,lit,day)+emission*lights*(1.-day)*(1.-.65*cloud);
 col+=air*(vec3(.125,.384,.82)*pow(rim,2.6)*(.14+.86*day)+vec3(.012,.061,.13)*day);
 col+=air*vec3(.35,.74,1.)*pow(rim,9.)*(.24+day*.85);
 col+=air*vec3(.16,.37,.65)*pow(rim,4.)*max(0.,d+.35);
 float polar=abs(n.y+.026*sin(48.*p.x+phase*.3)+.014*sin(100.*p.x));
 col+=vec3(.06,.91,.63)*aurora*(1.-day)*exp(-abs(polar-.916)*90.)*(.6+.4*sin(500.*p.x+phase));
 float temp=clamp(1.-winter*.85-h*.5+.07*sin(p.x*40.)+fine*.08,0.,1.);
 vec3 thermal=clamp(1.65-abs(4.*temp-vec3(3.6,2.3,1.05)),.05,1.);
 col=mix(col,thermal*(.53+land.g*.74),heat);
 col+=smog*vec3(.78,.42,.18)*smoothstep(.07,.36,city+fine*.2)*(1.-sea);
 col+=co2*vec3(.99,.14,.03)*smoothstep(.06,.3,texture2D(nightMap,p,5.).r);
 col+=pressure*vec3(.36,.76,.94)*smoothstep(.989,1.,cos(145.*p.y+sin(p.x*24.+phase*.25)*3.+sin(p.y*46.+p.x*11.)*2.));
 col+=zones*vec3(.33,.8,.99)*grid(vec2(p.x*24.+.5,.5));
 if(mode==6)col=vec3(.02,.7,.95)*(.09+land.g*.53*(1.-sea)+.72*grid(p*vec2(72.,36.))+.7*rim*rim);
 if(mode==7)col=mix(vec3(.08,.24,.32)*bath,vec3(.79,.54,.29)*(.42+h+grad.y*4.),1.-sea);
 if(eclipse>0.){
 vec3 toMoon=normalize(luna-pos);
 col*=.04+.96*smoothstep(.00035,.0095,length(sun-toMoon));
 }
 gl_FragColor=vec4(col,mode==6?.73:1.);
}
