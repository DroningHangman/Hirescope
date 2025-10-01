import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, deleteDoc, addDoc } from "firebase/firestore";
import { studentData } from "./student_data.js";

const firebaseConfig = {
  apiKey: "AIzaSyChp63j1VshEjpL6_i0z8UTvXkq6tFZe44",
  authDomain: "hirescope-9d7d7.firebaseapp.com",
  projectId: "hirescope-9d7d7",
  storageBucket: "hirescope-9d7d7.appspot.com",
  messagingSenderId: "170636407926",
  appId: "1:170636407926:web:2bf5ba1d3773c22f861b57"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const colRef = collection(db, `artifacts/${firebaseConfig.appId}/public/data/students`);

(async () => {
  const snap = await getDocs(colRef);
  for (const d of snap.docs) {
    await deleteDoc(d.ref);
  }
  for (const s of studentData) {
    await addDoc(colRef, s);
  }
  console.log("Reseed done");
})();
