// Firebase コンソールの「プロジェクトの設定 → マイアプリ」に出る値を貼り付ける。
// この値は公開されても問題ない（データは firestore.rules で守る）。
// apiKey が空のあいだは、共有なしの「お試しモード」で動く。
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyALaMOivfWHAQo2mRIhac9sqQIfZLw2XzA",
  authDomain: "circle-time-test.firebaseapp.com",
  projectId: "circle-time-test",
  storageBucket: "circle-time-test.firebasestorage.app",
  messagingSenderId: "692231575993",
  appId: "1:692231575993:web:043aeef8c0f5dfec443e68",
};
