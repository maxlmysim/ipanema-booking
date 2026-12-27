import {check, name, template, normalizePhone, verify} from './rules.js'

const key='legko:demo:v1'
const initial={admins:[{business:'Студия танцев Ипанема',phone:'+79990000000',slug:'demo',
  schedule:{days:[1,2,3,4,5,6,7],times:['09:00','10:30','12:00','14:00','16:00','17:30','19:00','20:30'],capacity:8}}],bookings:[]}
const stamp=b=>b.date+' '+b.time
const title=a=>a.business || a.first+' '+a.last
const moscow=()=>new Date(Date.now()+10800000).toISOString().slice(0,16).replace('T',' ')
function calendar(db,slug,now){
 const owner=db.admins.find(a=>a.slug===slug && a.schedule)
 check(owner,'Этот календарь доступен только в браузере, где его создали.',404)
 const {days,times,capacity}=owner.schedule
 const slots=[]
 const cursor=new Date(now.slice(0,10))
 for(let i=0;i<28;i++,cursor.setUTCDate(cursor.getUTCDate()+1)){
   if(!days.includes(cursor.getUTCDay()||7))continue
   const date=cursor.toISOString().slice(0,10)
   for(const time of times){
     if(date+' '+time<=now)continue
     const left=capacity-db.bookings.filter(b=>b.slug===slug&&b.date===date&&b.time===time).length
     if(left>0)slots.push({date,time,left})
   }
 }
 return {title:title(owner),capacity,slots}
}

function processRequest(endpoint,data){
 const db=JSON.parse(localStorage.getItem(key)) || structuredClone(initial)
 const save=()=>localStorage.setItem(key,JSON.stringify(db))
 const now=moscow()
 const [role,action]=endpoint.split('/')
 if(role==='calendar')return calendar(db,action,now)
 if(action==='logout'){delete db[role];return save()}
 if(action==='login'||role==='register'){
   const phone=verify(data)
   if(role!=='client'){
     const owner=db.admins.find(a=>a.phone===phone)
     if(role==='register'){
       check(!owner,'Календарь уже существует. Войдите по номеру телефона.')
       db.admins.push({phone,first:name(data.first),last:name(data.last),business:data.business.trim()})
     }else check(owner,'Календарь не найден. Зарегистрируйтесь.')
     db.admin=phone
   }else db.client=phone
   return save()
 }
 const admin=db.admins.find(a=>a.phone===db.admin)
 if(role==='admin'||role==='client'){
   check(db[role],'Войдите в аккаунт.',401)
   const profile=role==='admin'?admin:{phone:db.client}
   const bookings=db.bookings.filter(b=>role==='admin'?b.slug===admin.slug&&stamp(b)>now:b.phone===db.client)
    .map(b=>({...b,upcoming:stamp(b)>now})).sort((a,b)=>stamp(a).localeCompare(stamp(b)))
   return {...profile,bookings}
 }
 if(role==='schedule'){
   check(admin && admin.phone===data.owner,'Нужно войти ещё раз.',401)
   const next=template(data)
   const booked=db.bookings.filter(b=>b.slug===admin.slug && stamp(b)>now)
   for(const b of booked){
     check(next.times.includes(b.time)&&next.days.includes(new Date(b.date).getUTCDay()||7)&&
       booked.filter(x=>stamp(x)===stamp(b)).length<=next.capacity,'Новое расписание конфликтует с существующими записями.')
   }
   admin.slug ||= crypto.randomUUID()
   admin.schedule=next
   return save()
 }
 if(role==='booking-code'){
    const phone=normalizePhone(data.phone)
    name(data.first)
    name(data.last)
    const requestId=crypto.randomUUID()
    sessionStorage.setItem(key,JSON.stringify({requestId,phone,until:Date.now()+300000}))
    return {requestId}
 }
 if(role==='book'){
    const phone=verify(data)
    const pending=JSON.parse(sessionStorage.getItem(key))
    check(pending?.requestId===data.requestId&&pending.phone===phone&&pending.until>Date.now(),'Запросите новый код.')
    const {date,time,slug}=data
    const cal=calendar(db,slug,now)
    check(cal.slots.some(s=>s.time===time&&s.date===date),'Время недоступно.',409)
    check(!db.bookings.some(b=>stamp(b)===stamp(data)&&b.phone===phone&&b.slug===slug),'Вы уже записаны на это время.')
    db.bookings.push({id:crypto.randomUUID(),date,time,phone,slug,title:cal.title,first:name(data.first),last:name(data.last)})
    db.client=phone
    save()
    sessionStorage.removeItem(key)
    return
 }
 if(role==='cancel'){
   const i=db.bookings.findIndex(b=>b.id===data.id&&b.phone===db.client&&stamp(b)>now)
   check(i>=0,'Запись не найдена или уже началась.')
   db.bookings.splice(i,1)
   return save()
 }
 throw Error('Неизвестный запрос')
}
export async function request(endpoint,data){
 const run=()=>processRequest(endpoint,data)
 return navigator.locks?navigator.locks.request(key,run):run()
}
