// Firebase（ログインと共有データ）とのやりとりをまとめたファイル
import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {getAuth,onAuthStateChanged,GoogleAuthProvider,signInWithPopup,reauthenticateWithPopup,signOut,deleteUser} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {getFirestore,doc,collection,getDoc,setDoc,updateDoc,deleteDoc,deleteField,onSnapshot} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';

// users/{uid}            表示名と、入っている班（本人だけ）
// plans/{uid}            時間割の中身（本人だけ。すべての班で共通）
// groups/{gid}           班の名前とコード
// groups/{gid}/joins     コードが合っていた人の記録
// groups/{gid}/members   班のメンバーに見せる、表示名と「空き／埋まり」
export function open(config){
  const app=initializeApp(config),auth=getAuth(app),db=getFirestore(app);
  auth.languageCode='ja';
  const data=s=>s.exists()?s.data():null;
  const google=opt=>{const p=new GoogleAuthProvider();p.setCustomParameters(opt);return p};
  return {
    user:()=>auth.currentUser,
    onUser:cb=>onAuthStateChanged(auth,cb),
    login:async()=>(await signInWithPopup(auth,google({prompt:'select_account'}))).user,
    logout:()=>signOut(auth),
    reauth:()=>reauthenticateWithPopup(auth.currentUser,google({login_hint:auth.currentUser.email||''})),
    deleteAccount:()=>deleteUser(auth.currentUser),
    profile:async uid=>data(await getDoc(doc(db,'users',uid))),
    saveProfile:(uid,v)=>setDoc(doc(db,'users',uid),v,{merge:true}),
    dropGroup:(uid,gid)=>updateDoc(doc(db,'users',uid),{['groups.'+gid]:deleteField()}),
    plan:async uid=>data(await getDoc(doc(db,'plans',uid))),
    savePlan:(uid,v)=>setDoc(doc(db,'plans',uid),v),
    group:async gid=>data(await getDoc(doc(db,'groups',gid))),
    createGroup:(gid,v)=>setDoc(doc(db,'groups',gid),v),
    joined:async(gid,uid)=>(await getDoc(doc(db,'groups',gid,'joins',uid))).exists(),
    join:(gid,uid,code)=>setDoc(doc(db,'groups',gid,'joins',uid),{code}),
    saveMember:(gid,uid,v)=>setDoc(doc(db,'groups',gid,'members',uid),v),
    leave:async(gid,uid)=>{for(const c of ['members','joins'])await deleteDoc(doc(db,'groups',gid,c,uid))},
    removeMe:async uid=>{for(const c of ['plans','users'])await deleteDoc(doc(db,c,uid))},
    watch:(gid,cb,err)=>onSnapshot(collection(db,'groups',gid,'members'),s=>cb(s.docs.map(d=>({id:d.id,data:d.data()})),s.metadata.fromCache),err),
  };
}
