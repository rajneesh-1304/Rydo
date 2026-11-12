import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyCem3f80YTSdjmwfYr81gOQ-yI_DXmpLZU",
  authDomain: "rydo-eaefd.firebaseapp.com",
  projectId: "rydo-eaefd",
  storageBucket: "rydo-eaefd.firebasestorage.app",
  messagingSenderId: "658486032066",
  appId: "1:658486032066:web:667e11d178e88a66a16d5b",
  measurementId: "G-GCJ9PZT94T"
};

export const getFirebaseConfig = () => {
    const firebaseApp = initializeApp(firebaseConfig);
    const auth = getAuth(firebaseApp);
    
    const provider = new GoogleAuthProvider();
    
    return { auth, provider };
}

export const { auth, provider } = getFirebaseConfig();