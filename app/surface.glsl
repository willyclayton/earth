varying vec3 pos;
varying vec2 st;
uniform sampler2D dayMap,nightMap,heightMap,waterMap,cloudMap,tempMap,rainMap,radarMap;
uniform vec3 sun;
uniform vec4 radarBox;
uniform float daynight,lights,clouds,heat,rain;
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
 float d=dot(n,sun);
 float day=mix(1.,smoothstep(-.10,.12,d),daynight);
 float power=mix(.62,pow(max(0.,d),.5),daynight);
 float cloud=clouds*smoothstep(.08,1.,texture2D(cloudMap,g).r);
 col=mix(col,vec3(.90,.94,.98),cloud*.86);
 vec3 lit=col*(.22+power*.85);
 vec3 dark=col*vec3(.17,.21,.30)+vec3(.006,.012,.022);
 float city=max(0.,texture2D(nightMap,st).r-.063);
 col=mix(dark,lit,day)+vec3(1.,.66,.3)*city*1.7*lights*(1.-day)*(1.-.6*cloud);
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
 col=mix(col,wet,rain*smoothstep(.08,.35,mm)*.85);
 float glow=mix(1.,.2+.8*day,daynight);
 col+=(vec3(.10,.32,.70)*pow(rim,2.8)+vec3(.3,.66,1.)*pow(rim,9.))*glow*.8;
 gl_FragColor=vec4(col,1.);
}
