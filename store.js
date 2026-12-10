// Firebase（ログインと共有データ）とのやりとりをまとめたファイル
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {getAuth,onAuthStateChanged,GoogleAuthProvider,signInWithPopup,reauthenticateWithPopup,signOut,deleteUser} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {getFirestore,doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc,deleteField,onSnapshot,writeBatch,
  query,where,limit,serverTimestamp,Timestamp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

// users/{uid}           表示名と、入っている班（本人だけ）
// plans/{uid}           時間割の中身（本人だけ。すべての班で共通）
// teams/{gid}           班の名前・コード・作成者（owner）
// teams/{gid}/joins     コードが合っていた人の記録
// teams/{gid}/members   班のメンバーに見せる、表示名と「空き／埋まり」
// names/{nid}           班の名前 → 班のID（同じ名前の班を防ぐ）
// owners/{uid}          その人が作った班のID（1人1つまで）
// activity/{gid}        班が最後に開かれた日時（1年使われない班を消すため）
const KEEP_DAYS=365;

export function open(config){
  const app=initializeApp(config),auth=getAuth(app),db=getFirestore(app);
  auth.languageCode='ja';
  const D=(...p)=>doc(db,...p),data=s=>s.exists()?s.data():null,read=async(...p)=>data(await getDoc(D(...p)));
  const google=opt=>{const p=new GoogleAuthProvider();p.setCustomParameters(opt);return p};
  // 班に関わる4つの記録を、まとめて消す
  const dropTeam=(gid,t)=>{const b=writeBatch(db);b.delete(D('teams',gid));b.delete(D('names',t.nid));b.delete(D('owners',t.owner));b.delete(D('activity',gid));return b.commit()};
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
    ownedTeam:async uid=>((await read('owners',uid))||{}).gid||null,
    team:gid=>read('teams',gid),
    createTeam:async(uid,nid,name,code)=>{
      const gid='t'+doc(collection(db,'teams')).id,b=writeBatch(db);
      b.set(D('teams',gid),{name,code,owner:uid,nid});
      b.set(D('names',nid),{gid});
      b.set(D('owners',uid),{gid});
      b.set(D('activity',gid),{at:serverTimestamp()});
      b.set(D('teams',gid,'joins',uid),{code});
      await b.commit();
      return gid;
    },
    deleteTeam:async(gid,t,memberIds)=>{
      for(const m of memberIds)await deleteDoc(D('teams',gid,'members',m));
      await dropTeam(gid,t);
    },
    handover:(gid,from,to)=>{const b=writeBatch(db);b.update(D('teams',gid),{owner:to});b.set(D('owners',to),{gid});b.delete(D('owners',from));return b.commit()},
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
    leave:async(gid,uid)=>{for(const c of ['members','joins'])await deleteDoc(D('teams',gid,c,uid))},
    watch:(gid,cb,err)=>onSnapshot(collection(db,'teams',gid,'members'),s=>cb(s.docs.map(d=>({id:d.id,data:d.data()})),s.metadata.fromCache),err),
    watchTeam:(gid,cb,err)=>onSnapshot(D('teams',gid),s=>cb(data(s),s.metadata.fromCache),err),
  };
}
