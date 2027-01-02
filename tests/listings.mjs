// Isolated parsing and cache tests. These records never enter the app database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cityPage,parseListings,parseSchedule,makeFeed} from '../web/district.mjs';

const now=Date.parse('2026-07-01T10:00:00+05:30');
const tag=x=>'<script type="application/ld+json">'+JSON.stringify(x)+'</script>';
const host='https://www.district.in';
const url=host+'/movies/fixture-movie-tickets-in-chennai-MV123';
const image='https://cdn.district.in/movies-assets/images/cinema/sample%20(1).jpg';
const movie={'@type':'Movie',name:'Fixture',url,image,duration:'PT1H30M',inLanguage:['Tamil']};
const listing=tag({'@type':'ItemList',itemListElement:[{item:movie},{item:movie},null,
  {item:{...movie,url:url.replace('chennai','pune')}},{item:{...movie,url:url.replace('www.district.in','example.org')}}]})+
  '<a href="/movies/fixture-movie-tickets-in-chennai-MV123"><h5>Fixture</h5><span>U | Tamil and 1 more</span></a>';
const film={id:'MV123',title:'Fixture',url,poster:image,rating:'U',language:'Tamil',more:1};
const ticket=host+'/movies/seat-layout/x11?encsessionid=example&contentid=123';
const event={'@type':'ScreeningEvent',workPresented:movie,eventStatus:'https://schema.org/EventScheduled',
  location:{'@type':'MovieTheater',name:'Venue'},startDate:'2026-07-01T19:00:00+05:30',
  offers:{priceCurrency:'INR',price:170,availability:'https://schema.org/InStock',url:ticket}};
test('only distinct city-specific films and allowed artwork are included',()=>{
  assert.deepEqual(parseListings(listing,'chennai'),[film]);
  assert.throws(()=>cityPage('__proto__'));
  assert.throws(()=>parseListings('<body>blocked</body>','chennai'));
  assert.equal(parseListings(listing.replaceAll('cdn.district.in','example.org'),'chennai')[0].poster,'');
});
test('only upcoming scheduled sessions for the same title survive',()=>{
  const schedule=tag(movie)+tag(event)+tag(event)+tag({...event,startDate:'2026-07-01T09:00:00+05:30'})+
    tag({...event,eventStatus:'https://schema.org/EventCancelled',startDate:'2026-07-01T14:00:00+05:30'})+
    tag({...event,workPresented:{url:'https://example.org'},startDate:'2026-07-01T20:00:00+05:30'});
  const data=parseSchedule(schedule,film,now);
  assert.equal(data.minutes,90);
  assert.deepEqual(data.sessions,[{venue:'Venue',starts:'2026-07-01T13:30:00.000Z',format:'',price:170,status:'Listed'}]);
});
test('provider checkout URLs never reach Triploom sessions',()=>{
  const parse=patch=>parseSchedule(tag({...event,offers:{...event.offers,...patch}}),film,now).sessions[0];
  for(const url of [ticket.replace('123','999'),ticket+'&contentid=999',ticket.replace('district.in','example.org'),ticket+'&next=abc'])
    assert.equal(parse({url}).url,undefined);
  assert.equal(parse({availability:'https://schema.org/SoldOut'}).status,'Sold out');
  assert.equal(parse({priceCurrency:'USD'}).price,null);
});
test('single shared request, cache expiry, outage backoff and recovery',async()=>{
  let at=now,requests=0,fail=false;
  const feed=makeFeed(async address=>{
    requests++;if(fail)throw Error('offline');
    return address===cityPage('chennai')?listing:tag(movie)+tag(event);
  },()=>at);
  await Promise.all(Array.from({length:20},()=>feed.schedule('chennai',film.id)));
  assert.equal(requests,2);
  assert.equal(await feed.schedule('chennai','MV456'),null);
  at+=90001;fail=true;
  await assert.rejects(feed.schedule('chennai',film.id));
  await assert.rejects(feed.schedule('chennai',film.id));
  assert.equal(requests,3);
  at+=30001;fail=false;
  assert.equal((await feed.schedule('chennai',film.id)).sessions.length,1);
  assert.equal(requests,4);
  at+=300001;fail=true;
  await assert.rejects(feed.listings('chennai'));
  assert.equal(requests,5);
});

test('film details use only the matching movie and omit accessibility boilerplate',()=>{
  const info={...movie,description:'Two travellers meet. Accessibility through Audio Description',
    actor:[{name:'Lead'}],director:{name:'Director'},genre:'Romance'};
  const d=parseSchedule(tag({...info,url:'https://example.org',description:'Wrong'})+tag(info),film,now);
  assert.equal(d.synopsis,'Two travellers meet.');
  assert.deepEqual(d.cast,['Lead']);
  assert.deepEqual(d.directors,['Director']);
  assert.deepEqual(d.genres,['Romance']);
});

test('only extract YouTube IDs and finite Indian cinema coordinates',()=>{
  const time={...event,location:{...event.location,geo:{latitude:13.08,longitude:80.27}}};
  const info={...movie,trailer:{embedUrl:'https://www.youtube.com/embed/example1234?rel=0'}};
  const d=parseSchedule(tag(info)+tag(time),film,now);
  assert.equal(d.trailer,'example1234');
  assert.deepEqual(d.sessions[0].geo,{lat:13.08,lon:80.27});
  const invalid=parseSchedule(tag({...movie,video:'https://example.org/watch?v=example1234'}),film,now);
  assert.equal(invalid.trailer,undefined);
});
