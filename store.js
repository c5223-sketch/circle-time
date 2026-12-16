// Firebase（ログインと共有データ）とのやりとりをまとめたファイル
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {getAuth,onAuthStateChanged,GoogleAuthProvider,signInWithPopup,reauthenticateWithPopup,signOut,deleteUser} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {getFirestore,doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,deleteField,onSnapshot,writeBatch,
  query,where,limit,serverTimestamp,Timestamp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

// users/{uid}           表示名と、入っている班（本人だけ）
// plans/{uid}           時間割の中身（本人だけ。すべての班で共通）
// teams/{gid}           班の名前・コード・班長（owner）・休止中か（paused）・ミーティング（meetings）
// teams/{gid}/joins     コードが合っていた人の記録
// teams/{gid}/members   班のメンバーに見せる、表示名と「空き／埋まり」
// teams/{gid}/observers 観測者（集計に数えない人）
// names/{nid}           班の名前 → 班のID（同じ名前の班を防ぐ）
// owners/{枠}           その人が班長の班のID。枠は uid・uid_1・uid_2 の3つ（1人3つまで）
// admins/{uid}          全体の管理者（運営者が Firebase の画面で作る。アプリからは書けない）
// activity/{gid}        班が最後に開かれた日時（1年使われない班を消すため）
const KEEP_DAYS=365;
// 班の中にある、1人分の記録（joins は最後に消す）
const PARTS=['members','observers','joins'];

export function open(config){
  const app=initializeApp(config),auth=getAuth(app),db=getFirestore(app);
  auth.languageCode='ja';
  const D=(...p)=>doc(db,...p),data=s=>s.exists()?s.data():null,read=async(...p)=>data(await getDoc(D(...p)));
  const google=opt=>{const p=new GoogleAuthProvider();p.setCustomParameters(opt);return p};
  // 班に関わる4つの記録を、まとめて消す
  const dropTeam=(gid,t)=>{const b=writeBatch(db);b.delete(D('teams',gid));b.delete(D('names',t.nid));b.delete(D('owners',t.slot||t.owner));b.delete(D('activity',gid));return b.commit()};
  return {
    user:()=>auth.currentUser,
    onUser:cb=>onAuthStateChanged(auth,cb),
    login:async()=>(await signInWithPopup(auth,google({prompt:'select_account'}))).user,
    logout:()=>signOut(auth),
    reauth:()=>reauthenticateWithPopup(auth.currentUser,google({login_hint:auth.currentUser.email||''})),
    deleteAccount:()=>deleteUser(auth.currentUser),

    profile:uid=>read('users',uid),
    saveProfile:(uid,v)=>setDoc(D('users',uid),v,{merge:true}),
    dropGroup:(uid,gid)=>updateDoc(D('users',uid),{['groups.'+gid]:deleteField()}),
    plan:uid=>read('plans',uid),
    savePlan:(uid,v)=>setDoc(D('plans',uid),v),
    removeMe:async uid=>{for(const c of ['plans','users'])await deleteDoc(D(c,uid))},

    findTeam:async nid=>((await read('names',nid))||{}).gid||null,
    ownedTeams:async(uid,slots)=>{const r={};await Promise.all(slots.map(async k=>{const d=await read('owners',k);if(d)r[k]=d.gid}));return r},
    team:gid=>read('teams',gid),
    createTeam:async(uid,slot,nid,name,code)=>{
      const gid='t'+doc(collection(db,'teams')).id,b=writeBatch(db);
      b.set(D('teams',gid),{name,code,owner:uid,nid,slot});
      b.set(D('names',nid),{gid});
      b.set(D('owners',slot),{gid});
      b.set(D('activity',gid),{at:serverTimestamp()});
      b.set(D('teams',gid,'joins',uid),{code});
      await b.commit();
      return gid;
    },
    deleteTeam:async(gid,t,memberIds)=>{
      for(const m of memberIds)for(const c of PARTS)await deleteDoc(D('teams',gid,c,m));
      await dropTeam(gid,t);
    },
    // 相手の空いている枠を順に試して引き継ぐ
    handover:async(gid,t,to,slots)=>{
      let err;
      for(const slot of slots){
        const b=writeBatch(db);
        b.update(D('teams',gid),{owner:to,slot});b.set(D('owners',slot),{gid});b.delete(D('owners',t.slot||t.owner));
        try{await b.commit();return}catch(e){if(e.code!=='permission-denied')throw e;err=e}
      }
      throw err;
    },
    isAdmin:async uid=>!!(await read('admins',uid)),
    // すべての班（全体の管理者だけ）
    watchTeams:(cb,err)=>onSnapshot(collection(db,'teams'),s=>cb(s.docs.map(d=>({id:d.id,data:d.data()}))),err),
    // 休止中・ミーティングの変更（班長と全体の管理者）
    setTeam:(gid,v)=>updateDoc(D('teams',gid),v),
    isObserver:async(gid,uid)=>!!(await read('teams',gid,'observers',uid)),
    setCode:(gid,code)=>updateDoc(D('teams',gid),{code}),
    setObserver:(gid,uid,on)=>on?setDoc(D('teams',gid,'observers',uid),{on:true}):deleteDoc(D('teams',gid,'observers',uid)),
    kick:async(gid,uid)=>{for(const c of PARTS)await deleteDoc(D('teams',gid,c,uid))},
    touch:gid=>setDoc(D('activity',gid),{at:serverTimestamp()}),
    // 1年以上だれも開いていない班を消す
    sweep:async()=>{
      const old=Timestamp.fromMillis(Date.now()-(KEEP_DAYS+1)*864e5);
      for(const d of (await getDocs(query(collection(db,'activity'),where('at','<',old),limit(20)))).docs){
        try{const t=await read('teams',d.id);if(t)await dropTeam(d.id,t)}catch(e){}
      }
    },

    joined:async(gid,uid)=>!!(await read('teams',gid,'joins',uid)),
    join:(gid,uid,code)=>setDoc(D('teams',gid,'joins',uid),{code}),
    saveMember:(gid,uid,v)=>setDoc(D('teams',gid,'members',uid),v),
    leave:async(gid,uid)=>{for(const c of PARTS)await deleteDoc(D('teams',gid,c,uid))},
    watch:(gid,cb,err)=>onSnapshot(collection(db,'teams',gid,'members'),s=>cb(s.docs.map(d=>({id:d.id,data:d.data()})),s.metadata.fromCache),err),
    watchObservers:(gid,cb,err)=>onSnapshot(collection(db,'teams',gid,'observers'),s=>cb(s.docs.map(d=>d.id)),err),
    watchTeam:(gid,cb,err)=>onSnapshot(D('teams',gid),s=>cb(data(s),s.metadata.fromCache),err),
  };
}
