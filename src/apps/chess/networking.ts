// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getDatabase, ref, onValue, get, remove, update, runTransaction, DataSnapshot } from "firebase/database";

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
    apiKey: "AIzaSyAql9QEt6t6aXXAOUnLhFs0QpA2eNHR7E4",
    authDomain: "struglauk.firebaseapp.com",
    databaseURL: "https://struglauk-default-rtdb.firebaseio.com",
    projectId: "struglauk",
    storageBucket: "struglauk.firebasestorage.app",
    messagingSenderId: "235440467476",
    appId: "1:235440467476:web:fd2cdc5f6d8f3179f60101",
    measurementId: "G-EBFXSCT3PZ"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const database = getDatabase(app);

/* GET Data from Path */
export async function GET(path: string) {
    const snapshot = await get(ref(database, path));
    return snapshot.exists() ? snapshot.val() : null;
}

/* REMOVE Data from Path */
export async function REMOVE(path: string) {
    return remove(ref(database, path));
}

/* UPDATE Data at Path */
export async function UPDATE(path: string, data: object) {
    return update(ref(database, path), data);
}

/* Write data only if the path is still empty, so when both players write at once the first one wins */
export async function SetOnce(path: string, data: unknown) {
    return runTransaction(ref(database, path), current => current === null ? data : undefined, {applyLocally: false});
}

/* Read a value once. Unlike GET, waits for a connection rather than failing without one */
export async function Load<T>(path: string): Promise<T | null> {
    return new Promise(resolve => onValue(ref(database, path), snapshot => resolve(snapshot.val()), {onlyOnce: true}));
}

/* Call back with the current value (or null) and on every change. Returns a function to stop */
export function Subscribe<T>(path: string, callback: (data: T | null) => void) {
    return onValue(ref(database, path), (snapshot: DataSnapshot) => callback(snapshot.val()));
}

/* Wait on a value to be updated to a specified value in the database */
export async function WaitFor<T>(path: string, resolutionValue: T | undefined = undefined): Promise<T>{
    return await new Promise((resolve) => {
        const unsubscribe = onValue(ref(database, path), (snapshot: DataSnapshot) => {
            const data = snapshot.val();
            // Resolve when data takes any value
            if (resolutionValue === undefined && data !== null){
                unsubscribe();
                resolve(data);
            }
            // Resolve when data has specific value
            if (resolutionValue !== undefined && data === resolutionValue){
                unsubscribe();
                resolve(data); 
            }
        });
    });
}