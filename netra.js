

/* =====================================================
   NETRA CENTRAL JAVASCRIPT
   Firebase Authentication + Firestore + Cloudinary

   CENTRAL SERVICES:
   Authentication | Profiles | Posts | Stories | Friends
   NETRA NEWS | NETRATUBE | NETRA REELS
   Media Uploads | Theme
===================================================== */

import {
    initializeApp, getApps, getApp
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";

import {
    getAuth,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    updateProfile,
    setPersistence,
    browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";

import {
    getFirestore,
    doc,
    setDoc,
    getDoc,
    getDocs,
    addDoc,
    deleteDoc,
    updateDoc,
    collection,
    query,
    orderBy,
    onSnapshot,
    serverTimestamp,
    arrayUnion,
    arrayRemove,
    increment,
    where,
    limit,
    writeBatch,
    runTransaction
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";


/* =====================================================
   1. FIREBASE CONFIGURATION
===================================================== */

const firebaseConfig = {
    apiKey: "AIzaSyAjmtyoRTSGF9BSYoZB_CGfdFrUvrX3nOY",
    authDomain: "netra-7f36c.firebaseapp.com",
    databaseURL: "https://netra-7f36c-default-rtdb.firebaseio.com",
    projectId: "netra-7f36c",
    storageBucket: "netra-7f36c.firebasestorage.app",
    messagingSenderId: "60996646629",
    appId: "1:60996646629:web:fdfbdf76b4831370f2c60c",
    measurementId: "G-H3XRXG1M36"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);


/* =====================================================
   2. AUTHENTICATION PERSISTENCE
===================================================== */

const persistenceReady = setPersistence(
    auth,
    browserLocalPersistence
);


/* =====================================================
   3. CLOUDINARY CONFIGURATION
===================================================== */

const CLOUDINARY_CLOUD_NAME = "s3pxuxl0";
const CLOUDINARY_UPLOAD_PRESET = "netra_uploads";

const MAX_IMAGE_SIZE = 5 * 1024 * 1024 * 1024;
const MAX_VIDEO_SIZE = 5 * 1024 * 1024 * 1024;


/* =====================================================
   4. GLOBAL HELPERS
===================================================== */

function requireUser() {
    const user = auth.currentUser;

    if (!user) throw new Error("Please sign in to continue.");

    return user;
}

function cleanText(value, maxLength = 5000) {
    return String(value ?? "").trim().slice(0, maxLength);
}

function getProfileStorageKey(uid) {
    return `netraUser_${uid}`;
}

function getSavedProfile(user = auth.currentUser) {
    if (!user) return {};

    try {
        return JSON.parse(
            localStorage.getItem(getProfileStorageKey(user.uid)) || "{}"
        ) || {};
    } catch (error) {
        console.error("NETRA profile storage error:", error);
        return {};
    }
}

function cacheUserProfile(uid, profile) {
    if (!uid || !profile) return;

    try {
        localStorage.setItem(
            getProfileStorageKey(uid),
            JSON.stringify(profile)
        );
    } catch (error) {
        console.error("NETRA profile cache error:", error);
    }

    window.dispatchEvent(
        new CustomEvent("netraProfileUpdated", {
            detail: { uid }
        })
    );
}

function getUserName(user = auth.currentUser) {
    if (!user) return "Netra Member";

    const profile = getSavedProfile(user);

    return profile.name ||
        profile.displayName ||
        user.displayName ||
        user.email?.split("@")[0] ||
        "Netra Member";
}

function getProfileImage(user = auth.currentUser) {
    if (!user) return "";

    return getSavedProfile(user).profileImage || "";
}

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function showNotice(message, elementId = "notice") {
    const notice = document.getElementById(elementId);

    if (!notice) {
        console.info("NETRA:", message);
        return;
    }

    notice.textContent = message;
    notice.style.display = "block";

    clearTimeout(notice._netraTimer);

    notice._netraTimer = setTimeout(() => {
        notice.style.display = "none";
    }, 3000);
}


/* =====================================================
   5. PROFILE DISPLAY
===================================================== */

function updateProfileDisplay() {
    const user = auth.currentUser;
    if (!user) return;

    const name = getUserName(user);
    const photo = getProfileImage(user);
    const initial = name.trim().charAt(0).toUpperCase() || "N";

    [
        "topProfile",
        "composerAvatar",
        "accountAvatar",
        "profileAvatar"
    ].forEach(id => {
        const element = document.getElementById(id);
        if (!element) return;

        if (photo) {
            const img = document.createElement("img");
            img.src = photo;
            img.alt = "Profile photo";
            element.replaceChildren(img);
        } else {
            element.textContent = initial;
        }

        element.title = name;
    });
}


/* =====================================================
   6. THEME
===================================================== */

function applySavedTheme() {
    if (!document.body) return;

    const theme = localStorage.getItem("netra-theme");

    document.body.classList.toggle("dark", theme === "dark");
    document.body.classList.toggle("light", theme === "light");
}


/* =====================================================
   7. PUBLIC PROFILE DIRECTORY
===================================================== */

async function syncPublicProfile(profile = {}) {
    const user = requireUser();

    const profileRef = doc(db, "publicProfiles", user.uid);
    const existing = await getDoc(profileRef);

    const publicProfile = {
        uid: user.uid,

        name: cleanText(
            profile.name ||
            profile.displayName ||
            user.displayName ||
            user.email?.split("@")[0] ||
            "Netra Member",
            100
        ),

        username: cleanText(profile.username || "", 30)
            .replace(/^@/, "")
            .toLowerCase(),

        profileImage: cleanText(profile.profileImage || "", 2000),

        createdAt: existing.exists()
            ? existing.data().createdAt || serverTimestamp()
            : serverTimestamp(),

        updatedAt: serverTimestamp()
    };

    await setDoc(profileRef, publicProfile, { merge: true });

    return publicProfile;
}


/* =====================================================
   8. AUTHENTICATION
===================================================== */

async function registerUser(name, email, password, extraData = {}) {
    await persistenceReady;

    const cleanName = cleanText(name, 100);
    const cleanEmail = cleanText(email, 254).toLowerCase();

    if (!cleanName) throw new Error("Please enter your name.");
    if (!cleanEmail) throw new Error("Please enter your email address.");

    if (String(password || "").length < 6) {
        throw new Error("Your password must contain at least 6 characters.");
    }

    const credential = await createUserWithEmailAndPassword(
        auth,
        cleanEmail,
        password
    );

    const user = credential.user;

    try {
        await updateProfile(user, { displayName: cleanName });

        const profile = {
            uid: user.uid,
            name: cleanName,

            username: cleanText(extraData.username || "", 30)
                .replace(/^@/, "")
                .toLowerCase(),

            email: user.email || cleanEmail,
            dateOfBirth: cleanText(extraData.dateOfBirth || "", 20),
            gender: cleanText(extraData.gender || "", 30),

            bio: "",
            location: "",
            work: "",
            education: "",
            profileImage: "",
            coverImage: "",

            followers: 0,
            following: 0,
            friends: 0,

            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        };

        await setDoc(doc(db, "users", user.uid), profile);

        const cachedProfile = {
            ...profile,
            createdAt: null,
            updatedAt: null
        };

        cacheUserProfile(user.uid, cachedProfile);

        try {
            await syncPublicProfile(cachedProfile);
        } catch (error) {
            console.error("NETRA public profile creation error:", error);
        }

        return user;

    } catch (error) {
        console.error("NETRA profile creation error:", error);

        throw new Error(
            "Your NETRA account was created, but your profile could not be saved. " +
            "Please check your internet connection and Firestore permissions. " +
            "Details: " + (error.message || "Unknown error")
        );
    }
}

async function loginUser(email, password) {
    await persistenceReady;

    const cleanEmail = cleanText(email, 254).toLowerCase();

    if (!cleanEmail || !password) {
        throw new Error("Enter your email and password.");
    }

    const credential = await signInWithEmailAndPassword(
        auth,
        cleanEmail,
        password
    );

    return credential.user;
}

async function logoutUser() {
    await persistenceReady;
    await signOut(auth);
    return true;
}

function watchLoginStatus(callback) {
    return onAuthStateChanged(auth, callback);
}


/* =====================================================
   9. USER DATABASE
===================================================== */

async function saveUserData(uid, data) {
    const user = requireUser();

    if (uid !== user.uid) {
        throw new Error("You cannot edit another account's profile.");
    }

    const safeData = { ...data };

    [
        "uid",
        "email",
        "createdAt",
        "role",
        "isAdmin",
        "isFounder",
        "accountStatus",
        "suspensionReason",
        "suspendedAt",
        "suspendedBy"
    ].forEach(key => delete safeData[key]);

    await setDoc(
        doc(db, "users", user.uid),
        {
            ...safeData,
            uid: user.uid,
            email: user.email || "",
            updatedAt: serverTimestamp()
        },
        { merge: true }
    );

    const updatedProfile = {
        ...getSavedProfile(user),
        ...safeData,
        uid: user.uid,
        email: user.email || ""
    };

    cacheUserProfile(user.uid, updatedProfile);

    if (safeData.name) {
        await updateProfile(user, {
            displayName: cleanText(safeData.name, 100)
        });
    }

    updateProfileDisplay();

    try {
        await syncPublicProfile(updatedProfile);
    } catch (error) {
        console.error("NETRA public profile update error:", error);
    }

    return true;
}

async function getUserData(uid) {
    if (!uid) throw new Error("A user ID is required.");

    const snapshot = await getDoc(doc(db, "users", uid));

    return snapshot.exists() ? snapshot.data() : null;
}

async function getCurrentUserProfile() {
    const user = requireUser();
    const firestoreProfile = await getUserData(user.uid);

    if (firestoreProfile) {
        const mergedProfile = {
            ...getSavedProfile(user),
            ...firestoreProfile,
            uid: user.uid
        };

        cacheUserProfile(user.uid, mergedProfile);
        return mergedProfile;
    }

    return getSavedProfile(user);
}

function listenToUserProfile(uid, callback, onError = console.error) {
    if (!uid) throw new Error("A user ID is required.");

    return onSnapshot(
        doc(db, "users", uid),
        snapshot => {
            if (!snapshot.exists()) {
                callback(null);
                return;
            }

            const profile = {
                ...snapshot.data(),
                uid
            };

            if (auth.currentUser?.uid === uid) {
                cacheUserProfile(uid, profile);
                updateProfileDisplay();
            }

            callback(profile);
        },
        onError
    );
}


/* =====================================================
   10. CLOUDINARY MEDIA UPLOAD
===================================================== */

async function uploadMedia(file, folder = "uploads") {
    const user = requireUser();

    if (!file) throw new Error("Please select a file.");

    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif",
        "video/mp4",
        "video/webm",
        "video/quicktime"
    ];

    if (!allowedTypes.includes(file.type)) {
        throw new Error("Unsupported image or video file.");
    }

    const isVideo = file.type.startsWith("video/");
    const maximumSize = isVideo ? MAX_VIDEO_SIZE : MAX_IMAGE_SIZE;

    if (file.size > maximumSize) {
        throw new Error(
            isVideo
                ? "Video size cannot exceed 5GB in this uploader."
                : "Image size cannot exceed 5GB."
        );
    }

    const safeFolder = String(folder)
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 50) || "uploads";

    const formData = new FormData();

    formData.append("file", file);
    formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
    formData.append("folder", `netra/${user.uid}/${safeFolder}`);

    const url =
        `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/auto/upload`;

    const response = await fetch(url, {
        method: "POST",
        body: formData
    });

    const result = await response.json();

    if (!response.ok || !result.secure_url) {
        console.error("Cloudinary error:", result);
        throw new Error(result.error?.message || "Media upload failed.");
    }

    return result.secure_url;
}


/* =====================================================
   11. POSTS
===================================================== */

async function createPost({
    text = "",
    file = null,
    repostedFrom = null
} = {}) {
    const user = requireUser();
    const cleanPostText = cleanText(text, 10000);

    if (!cleanPostText && !file) {
        throw new Error("Write something or select media.");
    }

    const mediaUrl = file
        ? await uploadMedia(file, "posts")
        : null;

    return addDoc(collection(db, "posts"), {
        uid: user.uid,
        author: getUserName(user),
        authorPhoto: getProfileImage(user),
        text: cleanPostText,
        mediaUrl,
        mediaType: file
            ? (file.type.startsWith("video/") ? "video" : "image")
            : "",
        likes: [],
        comments: [],
        reposts: 0,
        repostedFrom,
        createdAt: serverTimestamp()
    });
}

function listenToPosts(callback, onError = console.error) {
    const postsQuery = query(
        collection(db, "posts"),
        orderBy("createdAt", "desc")
    );

    return onSnapshot(
        postsQuery,
        snapshot => callback(
            snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }))
        ),
        onError
    );
}

async function togglePostLike(postId) {
    const user = requireUser();
    const postRef = doc(db, "posts", postId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(postRef);

        if (!snapshot.exists()) throw new Error("Post no longer exists.");

        const likes = snapshot.data().likes || [];

        transaction.update(postRef, {
            likes: likes.includes(user.uid)
                ? arrayRemove(user.uid)
                : arrayUnion(user.uid)
        });
    });
}

async function addPostComment(postId, text) {
    const user = requireUser();
    const cleanComment = cleanText(text, 2000);

    if (!cleanComment) throw new Error("Write a comment first.");

    return updateDoc(doc(db, "posts", postId), {
        comments: arrayUnion({
            uid: user.uid,
            author: getUserName(user),
            authorPhoto: getProfileImage(user),
            text: cleanComment,
            createdAt: new Date().toISOString()
        })
    });
}

async function repostPost(postId) {
    const user = requireUser();
    const originalRef = doc(db, "posts", postId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(originalRef);

        if (!snapshot.exists()) throw new Error("This post no longer exists.");

        const original = snapshot.data();
        const newPostRef = doc(collection(db, "posts"));

        transaction.update(originalRef, {
            reposts: increment(1)
        });

        transaction.set(newPostRef, {
            uid: user.uid,
            author: getUserName(user),
            authorPhoto: getProfileImage(user),
            text: original.text || "",
            mediaUrl: original.mediaUrl || null,
            mediaType: original.mediaType || "",
            likes: [],
            comments: [],
            reposts: 0,
            repostedFrom: postId,
            createdAt: serverTimestamp()
        });

        return newPostRef;
    });
}

async function deleteOwnPost(postId) {
    const user = requireUser();
    const postRef = doc(db, "posts", postId);
    const snapshot = await getDoc(postRef);

    if (!snapshot.exists()) throw new Error("Post not found.");

    if (snapshot.data().uid !== user.uid) {
        throw new Error("You can only delete your own post.");
    }

    return deleteDoc(postRef);
}


/* =====================================================
   12. STORIES
===================================================== */

function isStoryActive(story) {
    if (!story) return false;

    const expiry = story.expiresAt;

    if (expiry) {
        const expiryTime = typeof expiry.toMillis === "function"
            ? expiry.toMillis()
            : new Date(expiry).getTime();

        return Number.isFinite(expiryTime) && expiryTime > Date.now();
    }

    const createdAt = story.createdAt;
    if (!createdAt) return false;

    const createdTime = typeof createdAt.toMillis === "function"
        ? createdAt.toMillis()
        : new Date(createdAt).getTime();

    return Number.isFinite(createdTime) &&
        createdTime + 24 * 60 * 60 * 1000 > Date.now();
}

async function createStory({ text = "", file = null } = {}) {
    const user = requireUser();
    const cleanStoryText = cleanText(text, 3000);

    if (!cleanStoryText && !file) {
        throw new Error("Write a status or select media.");
    }

    const mediaUrl = file
        ? await uploadMedia(file, "stories")
        : null;

    const now = Date.now();

    return addDoc(collection(db, "stories"), {
        uid: user.uid,
        author: getUserName(user),
        authorPhoto: getProfileImage(user),
        text: cleanStoryText,
        mediaUrl,
        mediaType: file
            ? (file.type.startsWith("video/") ? "video" : "image")
            : "",
        likes: [],
        comments: [],
        reposts: 0,
        createdAt: serverTimestamp(),
        expiresAt: new Date(now + 24 * 60 * 60 * 1000)
    });
}

function listenToStories(callback, onError = console.error) {
    const storiesQuery = query(
        collection(db, "stories"),
        orderBy("createdAt", "desc")
    );

    return onSnapshot(
        storiesQuery,
        snapshot => callback(
            snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .filter(isStoryActive)
        ),
        onError
    );
}

async function toggleStoryLike(storyId) {
    const user = requireUser();
    const storyRef = doc(db, "stories", storyId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(storyRef);

        if (!snapshot.exists()) throw new Error("Status no longer exists.");

        const story = snapshot.data();

        if (!isStoryActive(story)) {
            throw new Error("This status has expired.");
        }

        const likes = story.likes || [];

        transaction.update(storyRef, {
            likes: likes.includes(user.uid)
                ? arrayRemove(user.uid)
                : arrayUnion(user.uid)
        });
    });
}

async function addStoryComment(storyId, text) {
    const user = requireUser();
    const cleanComment = cleanText(text, 2000);

    if (!cleanComment) throw new Error("Write a comment first.");

    return updateDoc(doc(db, "stories", storyId), {
        comments: arrayUnion({
            uid: user.uid,
            author: getUserName(user),
            authorPhoto: getProfileImage(user),
            text: cleanComment,
            createdAt: new Date().toISOString()
        })
    });
}

async function repostStory(storyId) {
    const user = requireUser();
    const originalRef = doc(db, "stories", storyId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(originalRef);

        if (!snapshot.exists()) throw new Error("Status no longer exists.");

        const original = snapshot.data();

        if (!isStoryActive(original)) {
            throw new Error("This status has expired.");
        }

        const newStoryRef = doc(collection(db, "stories"));

        transaction.update(originalRef, {
            reposts: increment(1)
        });

        transaction.set(newStoryRef, {
            uid: user.uid,
            author: getUserName(user),
            authorPhoto: getProfileImage(user),
            text: original.text || "",
            mediaUrl: original.mediaUrl || null,
            mediaType: original.mediaType || "",
            likes: [],
            comments: [],
            reposts: 0,
            repostedFrom: storyId,
            createdAt: serverTimestamp(),
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
        });

        return newStoryRef;
    });
}

async function deleteOwnStory(storyId) {
    const user = requireUser();
    const storyRef = doc(db, "stories", storyId);
    const snapshot = await getDoc(storyRef);

    if (!snapshot.exists()) throw new Error("Status not found.");

    if (snapshot.data().uid !== user.uid) {
        throw new Error("You can only delete your own status.");
    }

    return deleteDoc(storyRef);
}


/* =====================================================
   13. FRIENDS SYSTEM
===================================================== */

function getFriendsCurrentUser() {
    return requireUser();
}

function makeFriendPerson(profile, fallbackUid = "") {
    return {
        uid: profile?.uid || fallbackUid,
        name: profile?.name || profile?.username || "Netra Member",
        username: profile?.username || "",
        profileImage: profile?.profileImage || ""
    };
}

async function netraSearchMembers(searchTerm = "") {
    const user = getFriendsCurrentUser();
    const search = cleanText(searchTerm, 100).toLowerCase();

    if (!search) return [];

    const snapshot = await getDocs(
        query(collection(db, "publicProfiles"), limit(100))
    );

    return snapshot.docs
        .map(item => ({
            uid: item.id,
            ...item.data()
        }))
        .filter(profile => {
            if (profile.uid === user.uid) return false;

            const name = String(profile.name || "").toLowerCase();
            const username = String(profile.username || "").toLowerCase();

            return name.includes(search) || username.includes(search);
        })
        .slice(0, 20);
}

async function netraGetPublicProfile(uid) {
    if (!uid) return null;

    const snapshot = await getDoc(doc(db, "publicProfiles", uid));

    if (!snapshot.exists()) return null;

    return {
        uid: snapshot.id,
        ...snapshot.data()
    };
}

async function netraAreFriends(uidA, uidB) {
    const first = await getDocs(
        query(
            collection(db, "friendships"),
            where("userA", "==", uidA),
            where("userB", "==", uidB),
            limit(1)
        )
    );

    if (!first.empty) return true;

    const second = await getDocs(
        query(
            collection(db, "friendships"),
            where("userA", "==", uidB),
            where("userB", "==", uidA),
            limit(1)
        )
    );

    return !second.empty;
}

async function netraSendFriendRequest(receiverId) {
    const user = getFriendsCurrentUser();

    if (!receiverId || receiverId === user.uid) {
        throw new Error("You cannot send a friend request to yourself.");
    }

    const receiverProfile = await netraGetPublicProfile(receiverId);

    if (!receiverProfile) {
        throw new Error("This NETRA member could not be found.");
    }

    if (await netraAreFriends(user.uid, receiverId)) {
        throw new Error("You are already friends with this member.");
    }

    const [sentSnapshot, receivedSnapshot] = await Promise.all([
        getDocs(query(
            collection(db, "friendRequests"),
            where("senderId", "==", user.uid)
        )),
        getDocs(query(
            collection(db, "friendRequests"),
            where("receiverId", "==", user.uid)
        ))
    ]);

    const alreadySent = sentSnapshot.docs.some(item =>
        item.data().receiverId === receiverId &&
        item.data().status === "pending"
    );

    if (alreadySent) {
        throw new Error("You have already sent this member a request.");
    }

    const alreadyReceived = receivedSnapshot.docs.some(item =>
        item.data().senderId === receiverId &&
        item.data().status === "pending"
    );

    if (alreadyReceived) {
        throw new Error(
            "This member has already sent you a request. Check your Requests tab."
        );
    }

    const requestRef = await addDoc(collection(db, "friendRequests"), {
        senderId: user.uid,
        receiverId,
        status: "pending",
        createdAt: serverTimestamp()
    });

    return {
        id: requestRef.id,
        profile: receiverProfile
    };
}

async function netraGetFriendsData() {
    const user = getFriendsCurrentUser();

    const [
        incomingSnapshot,
        outgoingSnapshot,
        firstFriendships,
        secondFriendships
    ] = await Promise.all([
        getDocs(query(
            collection(db, "friendRequests"),
            where("receiverId", "==", user.uid)
        )),
        getDocs(query(
            collection(db, "friendRequests"),
            where("senderId", "==", user.uid)
        )),
        getDocs(query(
            collection(db, "friendships"),
            where("userA", "==", user.uid)
        )),
        getDocs(query(
            collection(db, "friendships"),
            where("userB", "==", user.uid)
        ))
    ]);

    const incoming = incomingSnapshot.docs.filter(
        item => item.data().status === "pending"
    );

    const outgoing = outgoingSnapshot.docs.filter(
        item => item.data().status === "pending"
    );

    const friendshipMap = new Map();

    [...firstFriendships.docs, ...secondFriendships.docs].forEach(item => {
        friendshipMap.set(item.id, item);
    });

    const friendships = [...friendshipMap.values()];

    const friendIds = friendships.map(item => {
        const data = item.data();
        return data.userA === user.uid ? data.userB : data.userA;
    });

    const incomingIds = incoming.map(item => item.data().senderId);
    const outgoingIds = outgoing.map(item => item.data().receiverId);

    const allIds = [...new Set([
        ...friendIds,
        ...incomingIds,
        ...outgoingIds
    ])];

    const profiles = await Promise.all(
        allIds.map(uid => netraGetPublicProfile(uid))
    );

    const profileMap = {};

    profiles.forEach(profile => {
        if (profile) profileMap[profile.uid] = profile;
    });

    return {
        friends: friendships.map(item => {
            const data = item.data();

            const friendUid = data.userA === user.uid
                ? data.userB
                : data.userA;

            return {
                id: item.id,
                person: makeFriendPerson(profileMap[friendUid], friendUid)
            };
        }),

        requests: incoming.map(item => {
            const data = item.data();

            return {
                id: item.id,
                person: makeFriendPerson(
                    profileMap[data.senderId],
                    data.senderId
                )
            };
        }),

        sent: outgoing.map(item => {
            const data = item.data();

            return {
                id: item.id,
                person: makeFriendPerson(
                    profileMap[data.receiverId],
                    data.receiverId
                )
            };
        })
    };
}

async function netraGetIncomingFriendRequests() {
    return (await netraGetFriendsData()).requests;
}

async function netraGetSentFriendRequests() {
    return (await netraGetFriendsData()).sent;
}

async function netraGetFriends() {
    return (await netraGetFriendsData()).friends;
}

async function netraGetFriendSuggestions() {
    const user = getFriendsCurrentUser();
    const data = await netraGetFriendsData();

    const excluded = new Set([
        user.uid,
        ...data.friends.map(item => item.person.uid),
        ...data.requests.map(item => item.person.uid),
        ...data.sent.map(item => item.person.uid)
    ]);

    const snapshot = await getDocs(
        query(collection(db, "publicProfiles"), limit(100))
    );

    return snapshot.docs
        .map(item => ({
            uid: item.id,
            ...item.data()
        }))
        .filter(profile => !excluded.has(profile.uid))
        .slice(0, 20);
}

async function netraAcceptFriendRequest(requestId) {
    const user = getFriendsCurrentUser();
    const requestRef = doc(db, "friendRequests", requestId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(requestRef);

        if (!snapshot.exists()) throw new Error("Friend request not found.");

        const request = snapshot.data();

        if (
            request.receiverId !== user.uid ||
            request.status !== "pending"
        ) {
            throw new Error("You cannot accept this request.");
        }

        const sortedUsers = [user.uid, request.senderId].sort();
        const friendshipId = sortedUsers.join("_");

        const friendshipRef = doc(db, "friendships", friendshipId);

        transaction.update(requestRef, {
            status: "accepted",
            updatedAt: serverTimestamp()
        });

        transaction.set(friendshipRef, {
            userA: sortedUsers[0],
            userB: sortedUsers[1],
            requestId,
            createdAt: serverTimestamp()
        });
    });
}

async function netraDeclineFriendRequest(requestId) {
    const user = getFriendsCurrentUser();
    const requestRef = doc(db, "friendRequests", requestId);
    const snapshot = await getDoc(requestRef);

    if (!snapshot.exists()) throw new Error("This request no longer exists.");

    const data = snapshot.data();

    if (
        data.receiverId !== user.uid ||
        data.status !== "pending"
    ) {
        throw new Error("You cannot decline this request.");
    }

    await updateDoc(requestRef, {
        status: "declined",
        updatedAt: serverTimestamp()
    });

    return true;
}

async function netraCancelFriendRequest(requestId) {
    const user = getFriendsCurrentUser();
    const requestRef = doc(db, "friendRequests", requestId);
    const snapshot = await getDoc(requestRef);

    if (!snapshot.exists()) throw new Error("This request no longer exists.");

    if (snapshot.data().senderId !== user.uid) {
        throw new Error("You cannot cancel this request.");
    }

    await deleteDoc(requestRef);
    return true;
}

async function netraRemoveFriend(friendshipId) {
    const user = getFriendsCurrentUser();
    const friendshipRef = doc(db, "friendships", friendshipId);
    const snapshot = await getDoc(friendshipRef);

    if (!snapshot.exists()) {
        throw new Error("This friendship no longer exists.");
    }

    const data = snapshot.data();

    if (data.userA !== user.uid && data.userB !== user.uid) {
        throw new Error("You cannot remove this friendship.");
    }

    await deleteDoc(friendshipRef);
    return true;
}


/* =====================================================
   14. NETRA NEWS SERVICE
===================================================== */

const NEWS_COLLECTION = "news";
const NEWS_SAVED_COLLECTION = "newsSaved";
const NEWS_VIEWS_COLLECTION = "newsViews";

async function newsCreateArticle({
    title = "",
    description = "",
    category = "",
    file = null
} = {}) {
    const user = requireUser();

    const cleanTitle = cleanText(title, 150);
    const cleanDescription = cleanText(description, 10000);
    const cleanCategory = cleanText(category, 50);

    const allowedCategories = [
        "Technology",
        "Business",
        "Politics",
        "Education",
        "Entertainment",
        "Sports",
        "Lifestyle"
    ];

    if (!cleanTitle || !cleanDescription || !cleanCategory) {
        throw new Error("Complete all required news fields.");
    }

    if (!allowedCategories.includes(cleanCategory)) {
        throw new Error("Select a valid news category.");
    }

    let imageUrl = "";

    if (file) {
        if (!file.type.startsWith("image/")) {
            throw new Error("Please select a valid image.");
        }

        if (file.size > 10 * 1024 * 1024) {
            throw new Error("News images cannot exceed 10MB.");
        }

        imageUrl = await uploadMedia(file, "news");
    }

    return addDoc(collection(db, NEWS_COLLECTION), {
        authorId: user.uid,
        authorName: getUserName(user),
        authorPhoto: getProfileImage(user),
        title: cleanTitle,
        description: cleanDescription,
        category: cleanCategory,
        imageUrl,
        likes: [],
        likeCount: 0,
        commentCount: 0,
        viewCount: 0,
        createdAt: serverTimestamp()
    });
}

function newsListenToArticles(callback, onError = console.error) {
    return onSnapshot(
        query(
            collection(db, NEWS_COLLECTION),
            orderBy("createdAt", "desc"),
            limit(100)
        ),
        snapshot => callback(
            snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }))
        ),
        onError
    );
}

async function newsToggleLike(articleId) {
    const user = requireUser();
    const articleRef = doc(db, NEWS_COLLECTION, articleId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(articleRef);

        if (!snapshot.exists()) {
            throw new Error("This news article no longer exists.");
        }

        const likes = snapshot.data().likes || [];
        const alreadyLiked = likes.includes(user.uid);

        transaction.update(articleRef, {
            likes: alreadyLiked
                ? arrayRemove(user.uid)
                : arrayUnion(user.uid),
            likeCount: increment(alreadyLiked ? -1 : 1)
        });

        return !alreadyLiked;
    });
}

async function newsToggleSaved(articleId) {
    const user = requireUser();

    const articleRef = doc(db, NEWS_COLLECTION, articleId);
    const savedRef = doc(
        db,
        NEWS_SAVED_COLLECTION,
        `${user.uid}_${articleId}`
    );

    return runTransaction(db, async transaction => {
        const article = await transaction.get(articleRef);

        if (!article.exists()) {
            throw new Error("This article no longer exists.");
        }

        const saved = await transaction.get(savedRef);

        if (saved.exists()) {
            transaction.delete(savedRef);
            return false;
        }

        transaction.set(savedRef, {
            uid: user.uid,
            articleId,
            savedAt: serverTimestamp()
        });

        return true;
    });
}

async function newsGetSavedIds() {
    const user = requireUser();

    const snapshot = await getDocs(
        query(
            collection(db, NEWS_SAVED_COLLECTION),
            where("uid", "==", user.uid)
        )
    );

    return snapshot.docs
        .map(item => item.data().articleId)
        .filter(Boolean);
}

async function newsDeleteArticle(articleId) {
    const user = requireUser();
    const articleRef = doc(db, NEWS_COLLECTION, articleId);
    const snapshot = await getDoc(articleRef);

    if (!snapshot.exists()) throw new Error("Article not found.");

    if (snapshot.data().authorId !== user.uid) {
        throw new Error("You can only delete your own articles.");
    }

    await deleteDoc(articleRef);
    return true;
}

async function newsRecordView(articleId) {
    const user = requireUser();

    const articleRef = doc(db, NEWS_COLLECTION, articleId);
    const viewRef = doc(
        db,
        NEWS_VIEWS_COLLECTION,
        `${articleId}_${user.uid}`
    );

    return runTransaction(db, async transaction => {
        const article = await transaction.get(articleRef);

        if (!article.exists()) throw new Error("Article not found.");

        const view = await transaction.get(viewRef);

        if (view.exists()) return { recorded: false };

        transaction.set(viewRef, {
            articleId,
            uid: user.uid,
            viewedAt: serverTimestamp()
        });

        transaction.update(articleRef, {
            viewCount: increment(1)
        });

        return { recorded: true };
    });
}

function newsListenToComments(articleId, callback, onError = console.error) {
    return onSnapshot(
        query(
            collection(db, NEWS_COLLECTION, articleId, "comments"),
            orderBy("createdAt", "asc")
        ),
        snapshot => callback(
            snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }))
        ),
        onError
    );
}

async function newsAddComment(articleId, text) {
    const user = requireUser();
    const cleanComment = cleanText(text, 1000);

    if (!cleanComment) throw new Error("Write a comment first.");

    const articleRef = doc(db, NEWS_COLLECTION, articleId);
    const article = await getDoc(articleRef);

    if (!article.exists()) {
        throw new Error("This article no longer exists.");
    }

    const commentRef = doc(
        collection(db, NEWS_COLLECTION, articleId, "comments")
    );

    await runTransaction(db, async transaction => {
        const latestArticle = await transaction.get(articleRef);

        if (!latestArticle.exists()) {
            throw new Error("This article no longer exists.");
        }

        transaction.set(commentRef, {
            authorId: user.uid,
            authorName: getUserName(user),
            authorPhoto: getProfileImage(user),
            text: cleanComment,
            createdAt: serverTimestamp()
        });

        transaction.update(articleRef, {
            commentCount: increment(1)
        });
    });

    return commentRef;
}

async function newsDeleteComment(articleId, commentId) {
    const user = requireUser();

    const commentRef = doc(
        db,
        NEWS_COLLECTION,
        articleId,
        "comments",
        commentId
    );

    const articleRef = doc(db, NEWS_COLLECTION, articleId);

    return runTransaction(db, async transaction => {
        const comment = await transaction.get(commentRef);
        const article = await transaction.get(articleRef);

        if (!comment.exists() || !article.exists()) {
            throw new Error("Comment or article not found.");
        }

        if (comment.data().authorId !== user.uid) {
            throw new Error("You can only delete your own comment.");
        }

        transaction.delete(commentRef);

        transaction.update(articleRef, {
            commentCount: increment(-1)
        });

        return true;
    });
}

function newsListenToTrending(callback, onError = console.error) {
    return onSnapshot(
        query(
            collection(db, NEWS_COLLECTION),
            orderBy("createdAt", "desc"),
            limit(5)
        ),
        snapshot => callback(
            snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }))
        ),
        onError
    );
}

function newsListenToPopular(callback, onError = console.error) {
    return onSnapshot(
        query(
            collection(db, NEWS_COLLECTION),
            orderBy("viewCount", "desc"),
            limit(5)
        ),
        snapshot => callback(
            snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }))
        ),
        onError
    );
}

async function newsGetRecommendations(maxResults = 5) {
    const user = auth.currentUser;

    const snapshot = await getDocs(
        query(
            collection(db, NEWS_COLLECTION),
            orderBy("createdAt", "desc"),
            limit(50)
        )
    );

    let articles = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
    }));

    if (user) {
        const profile = getSavedProfile(user);

        const interests = Array.isArray(profile.interests)
            ? profile.interests.map(value => String(value).toLowerCase())
            : [];

        if (interests.length) {
            const preferred = articles.filter(article =>
                interests.includes(
                    String(article.category || "").toLowerCase()
                )
            );

            if (preferred.length) articles = preferred;
        }

        articles = articles.filter(
            article => article.authorId !== user.uid
        );
    }

    const safeLimit = Math.max(
        1,
        Math.min(Number(maxResults) || 5, 20)
    );

    return articles.slice(0, safeLimit);
}


/* =====================================================
   15. NETRATUBE SERVICE
===================================================== */

const TUBE_COLLECTION = "videos";
const TUBE_LIBRARY_COLLECTION = "videoLibrary";
const TUBE_FOLLOW_COLLECTION = "creatorSubscriptions";

// Maximum video size: 500 GB
const TUBE_MAX_VIDEO_SIZE = 500 * 1024 * 1024 * 1024;

// Upload chunk size: 500 MB
const TUBE_CHUNK_SIZE = 500 * 1024 * 1024;

const TUBE_ALLOWED_VIDEO_TYPES = [
    "video/mp4",
    "video/webm",
    "video/quicktime"
];

const TUBE_ALLOWED_CATEGORIES = [
    "Entertainment",
    "Education",
    "Music",
    "Gaming",
    "Technology",
    "News",
    "Sports",
    "Other"
];


function tubeCreateUploadId() {
    if (
        typeof crypto !== "undefined" &&
        typeof crypto.randomUUID === "function"
    ) {
        return crypto.randomUUID();
    }

    return (
        "netra-" +
        Date.now().toString(36) +
        "-" +
        Math.random().toString(36).slice(2) +
        "-" +
        Math.random().toString(36).slice(2)
    );
}


function tubeUploadChunk({
    file,
    start,
    end,
    uploadId,
    folder,
    signal,
    onChunkProgress
}) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const formData = new FormData();

        const chunk = file.slice(start, end);

        formData.append("file", chunk, file.name);
        formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
        formData.append("folder", folder);

        const uploadUrl =
            `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/video/upload`;

        let settled = false;

        function cleanup() {
            if (signal) {
                signal.removeEventListener("abort", abortUpload);
            }

            xhr.upload.onprogress = null;
            xhr.onload = null;
            xhr.onerror = null;
            xhr.onabort = null;
        }

        function finishError(error) {
            if (settled) return;

            settled = true;
            cleanup();
            reject(error);
        }

        function abortUpload() {
            xhr.abort();
        }

        if (signal?.aborted) {
            reject(new Error("Video upload was cancelled."));
            return;
        }

        xhr.open("POST", uploadUrl);

        xhr.setRequestHeader(
            "X-Unique-Upload-Id",
            uploadId
        );

        xhr.setRequestHeader(
            "Content-Range",
            `bytes ${start}-${end - 1}/${file.size}`
        );

        xhr.upload.addEventListener("progress", event => {
            if (
                event.lengthComputable &&
                typeof onChunkProgress === "function"
            ) {
                onChunkProgress(event.loaded);
            }
        });

        xhr.onload = () => {
            let result = {};

            try {
                result = JSON.parse(xhr.responseText || "{}");
            } catch (error) {
                finishError(
                    new Error("Cloudinary returned an invalid response.")
                );
                return;
            }

            if (xhr.status < 200 || xhr.status >= 300) {
                finishError(
                    new Error(
                        result.error?.message ||
                        `Cloudinary upload failed with status ${xhr.status}.`
                    )
                );
                return;
            }

            settled = true;
            cleanup();

            resolve(result);
        };

        xhr.onerror = () => {
            finishError(
                new Error("Network error while uploading a video chunk.")
            );
        };

        xhr.onabort = () => {
            finishError(
                new Error("Video upload was cancelled.")
            );
        };

        if (signal) {
            signal.addEventListener(
                "abort",
                abortUpload,
                { once: true }
            );
        }

        xhr.send(formData);
    });
}


async function tubeUploadVideoFile(
    file,
    {
        signal = null,
        onProgress = null
    } = {}
) {
    const user = requireUser();

    if (!file) {
        throw new Error("Please select a video.");
    }

    if (!TUBE_ALLOWED_VIDEO_TYPES.includes(file.type)) {
        throw new Error("Please select an MP4, WebM or MOV video.");
    }

    if (file.size <= 0) {
        throw new Error("The selected video is empty.");
    }

    if (file.size > TUBE_MAX_VIDEO_SIZE) {
        throw new Error("NetraTube videos cannot exceed 100GB.");
    }

    if (signal?.aborted) {
        throw new Error("Video upload was cancelled.");
    }

    const uploadId = tubeCreateUploadId();
    const folder = `netra/${user.uid}/videos`;

    let uploadedBytes = 0;
    let finalResult = null;

    const totalChunks = Math.ceil(
        file.size / TUBE_CHUNK_SIZE
    );

    for (
        let chunkIndex = 0;
        chunkIndex < totalChunks;
        chunkIndex++
    ) {
        if (signal?.aborted) {
            throw new Error("Video upload was cancelled.");
        }

        const start = chunkIndex * TUBE_CHUNK_SIZE;

        const end = Math.min(
            start + TUBE_CHUNK_SIZE,
            file.size
        );

        const currentChunkSize = end - start;

        const result = await tubeUploadChunk({
            file,
            start,
            end,
            uploadId,
            folder,
            signal,

            onChunkProgress: loaded => {
                if (typeof onProgress !== "function") return;

                const totalUploaded = Math.min(
                    file.size,
                    uploadedBytes + loaded
                );

                const percentage = Math.min(
                    99,
                    Math.floor(
                        (totalUploaded / file.size) * 100
                    )
                );

                onProgress(percentage);
            }
        });

        uploadedBytes += currentChunkSize;

        if (result.secure_url) {
            finalResult = result;
        }

        if (typeof onProgress === "function") {
            const percentage = Math.min(
                99,
                Math.floor(
                    (uploadedBytes / file.size) * 100
                )
            );

            onProgress(percentage);
        }
    }

    if (!finalResult || !finalResult.secure_url) {
        throw new Error(
            "Cloudinary did not return the completed video. " +
            "Please check your Cloudinary upload configuration."
        );
    }

    if (typeof onProgress === "function") {
        onProgress(100);
    }

    return {
        videoUrl: finalResult.secure_url,
        publicId: finalResult.public_id || "",
        duration: Number(finalResult.duration || 0),
        format: finalResult.format || "",
        bytes: Number(finalResult.bytes || file.size),
        width: Number(finalResult.width || 0),
        height: Number(finalResult.height || 0)
    };
}


async function tubePublishVideo({
    title = "",
    description = "",
    category = "Other",
    file = null,
    signal = null,
    onProgress = null
} = {}) {
    const user = requireUser();

    const cleanTitle = cleanText(title, 150);
    const cleanDescription = cleanText(description, 5000);
    const cleanCategory = cleanText(category, 50);

    if (!cleanTitle) throw new Error("Enter a title for your video.");
    if (!file) throw new Error("Select a video to upload.");

    if (!TUBE_ALLOWED_CATEGORIES.includes(cleanCategory)) {
        throw new Error("Select a valid NetraTube category.");
    }

    const uploaded = await tubeUploadVideoFile(file, {
        signal,
        onProgress
    });

    const videoData = {
        title: cleanTitle,
        description: cleanDescription,
        category: cleanCategory,

        videoUrl: uploaded.videoUrl,
        thumbnailUrl: "",

        cloudinaryPublicId: uploaded.publicId,
        duration: uploaded.duration,
        format: uploaded.format,
        fileSize: uploaded.bytes,
        width: uploaded.width,
        height: uploaded.height,

        creator: getUserName(user),
        creatorPhoto: getProfileImage(user),

        ownerUid: user.uid,
        uid: user.uid,

        views: 0,
        likes: [],
        likeCount: 0,

        status: "published",
        allowDownload: false,

        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    };

    const videoRef = await addDoc(
        collection(db, TUBE_COLLECTION),
        videoData
    );

    return {
        id: videoRef.id,
        ...videoData,
        videoUrl: uploaded.videoUrl,
        title: cleanTitle,
        category: cleanCategory
    };
}


function tubeListenToVideos(
    callback,
    onError = console.error,
    contentType = "tube"
) {
    const videosQuery = query(
        collection(db, TUBE_COLLECTION),
        orderBy("createdAt", "desc"),
        limit(100)
    );

    return onSnapshot(
        videosQuery,
        snapshot => {
            const videos = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .filter(video => {
                    if (
                        video.status === "deleted" ||
                        video.status === "draft"
                    ) {
                        return false;
                    }

                    if (contentType === "reel") {
                        return video.contentType === "reel";
                    }

                    if (contentType === "tube") {
                        return (
                            !video.contentType ||
                            video.contentType === "tube"
                        );
                    }

                    return video.contentType === contentType;
                });

            callback(videos);
        },
        error => {
            console.error(
                `NETRA ${contentType} video listener error:`,
                error
            );

            if (typeof onError === "function") {
                onError(error);
            }
        }
    );
}


async function tubeGetVideo(videoId) {
    if (!videoId) throw new Error("A video ID is required.");

    const snapshot = await getDoc(doc(db, TUBE_COLLECTION, videoId));

    if (!snapshot.exists()) return null;

    return {
        id: snapshot.id,
        ...snapshot.data()
    };
}


async function tubeRecordView(videoId) {
    requireUser();

    if (!videoId) throw new Error("A video ID is required.");

    const videoRef = doc(db, TUBE_COLLECTION, videoId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(videoRef);

        if (!snapshot.exists()) {
            throw new Error("This video no longer exists.");
        }

        transaction.update(videoRef, {
            views: increment(1),
            updatedAt: serverTimestamp()
        });

        return true;
    });
}


async function tubeToggleLike(videoId) {
    const user = requireUser();

    if (!videoId) throw new Error("A video ID is required.");

    const videoRef = doc(db, TUBE_COLLECTION, videoId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(videoRef);

        if (!snapshot.exists()) {
            throw new Error("This video no longer exists.");
        }

        const video = snapshot.data();
        const likes = Array.isArray(video.likes) ? video.likes : [];
        const alreadyLiked = likes.includes(user.uid);

        transaction.update(videoRef, {
            likes: alreadyLiked
                ? arrayRemove(user.uid)
                : arrayUnion(user.uid),

            likeCount: increment(alreadyLiked ? -1 : 1),
            updatedAt: serverTimestamp()
        });

        return !alreadyLiked;
    });
}


function tubeListenToComments(
    videoId,
    callback,
    onError = console.error
) {
    if (!videoId) throw new Error("A video ID is required.");

    return onSnapshot(
        query(
            collection(db, TUBE_COLLECTION, videoId, "comments"),
            orderBy("createdAt", "asc")
        ),
        snapshot => callback(
            snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }))
        ),
        onError
    );
}


async function tubeAddComment(videoId, text) {
    const user = requireUser();
    const cleanComment = cleanText(text, 2000);

    if (!videoId) throw new Error("A video ID is required.");
    if (!cleanComment) throw new Error("Write a comment first.");

    const videoRef = doc(db, TUBE_COLLECTION, videoId);
    const videoSnapshot = await getDoc(videoRef);

    if (!videoSnapshot.exists()) {
        throw new Error("This video no longer exists.");
    }

    return addDoc(
        collection(db, TUBE_COLLECTION, videoId, "comments"),
        {
            uid: user.uid,
            author: getUserName(user),
            authorPhoto: getProfileImage(user),
            text: cleanComment,
            createdAt: serverTimestamp()
        }
    );
}


function tubeNormalizeLibraryType(type) {
    const allowedTypes = [
        "history",
        "later",
        "watchLater",
        "watchHistory"
    ];

    if (!allowedTypes.includes(type)) {
        throw new Error("Invalid video library category.");
    }

    return type;
}


async function tubeSaveLibraryItem(type, video) {
    const user = requireUser();

    type = tubeNormalizeLibraryType(type);

    if (!video || !video.id) {
        throw new Error("A valid video is required.");
    }

    const libraryId = `${type}_${video.id}`;

    const libraryRef = doc(
        db,
        "users",
        user.uid,
        TUBE_LIBRARY_COLLECTION,
        libraryId
    );

    await setDoc(
        libraryRef,
        {
            videoId: video.id,
            type,

            title: cleanText(video.title || "", 150),
            description: cleanText(video.description || "", 5000),

            videoUrl: video.videoUrl || "",
            thumbnailUrl: video.thumbnailUrl || "",

            creator: video.creator || "",
            creatorPhoto: video.creatorPhoto || "",

            category: video.category || "",
            savedAt: serverTimestamp()
        },
        { merge: true }
    );

    return true;
}


async function tubeRemoveLibraryItem(type, videoId) {
    const user = requireUser();

    type = tubeNormalizeLibraryType(type);

    if (!videoId) throw new Error("A video ID is required.");

    const libraryId = `${type}_${videoId}`;

    await deleteDoc(
        doc(
            db,
            "users",
            user.uid,
            TUBE_LIBRARY_COLLECTION,
            libraryId
        )
    );

    return true;
}


async function tubeGetLibrary(type = "") {
    const user = requireUser();

    if (type) type = tubeNormalizeLibraryType(type);

    const snapshot = await getDocs(
        collection(
            db,
            "users",
            user.uid,
            TUBE_LIBRARY_COLLECTION
        )
    );

    let items = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
    }));

    if (type) {
        items = items.filter(item => item.type === type);
    }

    items.sort((a, b) => {
        const getTime = value => {
            if (!value) return 0;
            if (typeof value.toMillis === "function") {
                return value.toMillis();
            }
            return new Date(value).getTime() || 0;
        };

        return getTime(b.savedAt) - getTime(a.savedAt);
    });

    return items;
}


function tubeListenToMyVideos(callback, onError = console.error) {
    const user = requireUser();

    const videosQuery = query(
        collection(db, TUBE_COLLECTION),
        where("ownerUid", "==", user.uid),
        orderBy("createdAt", "desc")
    );

    return onSnapshot(
        videosQuery,
        snapshot => callback(
            snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }))
        ),
        onError
    );
}


async function tubeDeleteOwnVideo(videoId) {
    const user = requireUser();

    if (!videoId) throw new Error("A video ID is required.");

    const videoRef = doc(db, TUBE_COLLECTION, videoId);
    const snapshot = await getDoc(videoRef);

    if (!snapshot.exists()) throw new Error("Video not found.");

    const video = snapshot.data();
    const ownerId = video.ownerUid || video.uid;

    if (ownerId !== user.uid) {
        throw new Error("You can only delete your own videos.");
    }

    await deleteDoc(videoRef);

    return true;
}


/* =====================================================
   15.16 NETRATUBE CREATOR FOLLOW SYSTEM
===================================================== */

function tubeGetSubscriptionId(followerId, creatorId) {
    return `${followerId}_${creatorId}`;
}


async function tubeToggleCreatorSubscription(creatorId) {
    const user = requireUser();

    if (!creatorId) {
        throw new Error("A creator ID is required.");
    }

    if (creatorId === user.uid) {
        throw new Error("You cannot follow yourself.");
    }

    const creatorProfile = await netraGetPublicProfile(creatorId);

    if (!creatorProfile) {
        throw new Error("This creator could not be found.");
    }

    const subscriptionId = tubeGetSubscriptionId(
        user.uid,
        creatorId
    );

    const subscriptionRef = doc(
        db,
        TUBE_FOLLOW_COLLECTION,
        subscriptionId
    );

    return runTransaction(db, async transaction => {
        const existing = await transaction.get(subscriptionRef);

        if (existing.exists()) {
            transaction.delete(subscriptionRef);
            return {
                following: false,
                creatorId
            };
        }

        transaction.set(subscriptionRef, {
            followerId: user.uid,
            creatorId,

            followerName: getUserName(user),
            followerPhoto: getProfileImage(user),

            creatorName:
                creatorProfile.name ||
                creatorProfile.username ||
                "Netra Creator",

            creatorPhoto: creatorProfile.profileImage || "",

            createdAt: serverTimestamp()
        });

        return {
            following: true,
            creatorId
        };
    });
}


async function tubeIsFollowingCreator(creatorId) {
    const user = requireUser();

    if (!creatorId) {
        throw new Error("A creator ID is required.");
    }

    if (creatorId === user.uid) return false;

    const subscriptionId = tubeGetSubscriptionId(
        user.uid,
        creatorId
    );

    const snapshot = await getDoc(
        doc(db, TUBE_FOLLOW_COLLECTION, subscriptionId)
    );

    return snapshot.exists();
}


async function tubeGetFollowingCreators() {
    const user = requireUser();

    const snapshot = await getDocs(
        query(
            collection(db, TUBE_FOLLOW_COLLECTION),
            where("followerId", "==", user.uid)
        )
    );

    return snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
    }));
}


async function tubeGetCreatorFollowers(creatorId) {
    if (!creatorId) {
        throw new Error("A creator ID is required.");
    }

    const snapshot = await getDocs(
        query(
            collection(db, TUBE_FOLLOW_COLLECTION),
            where("creatorId", "==", creatorId)
        )
    );

    return snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
    }));
}


function tubeListenToCreatorFollowers(
    creatorId,
    callback,
    onError = console.error
) {
    if (!creatorId) {
        throw new Error("A creator ID is required.");
    }

    const followersQuery = query(
        collection(db, TUBE_FOLLOW_COLLECTION),
        where("creatorId", "==", creatorId)
    );

    return onSnapshot(
        followersQuery,
        snapshot => {
            callback(
                snapshot.docs.map(item => ({
                    id: item.id,
                    ...item.data()
                }))
            );
        },
        onError
    );
}


function tubeListenToFollowingCreators(
    callback,
    onError = console.error
) {
    const user = requireUser();

    const followingQuery = query(
        collection(db, TUBE_FOLLOW_COLLECTION),
        where("followerId", "==", user.uid)
    );

    return onSnapshot(
        followingQuery,
        snapshot => {
            callback(
                snapshot.docs.map(item => ({
                    id: item.id,
                    ...item.data()
                }))
            );
        },
        onError
    );
}


function tubeListenToFollowingVideos(
    callback,
    onError = console.error
) {
    const user = requireUser();

    let followingIds = new Set();
    let latestVideos = [];
    let followingLoaded = false;
    let videosLoaded = false;

    function publishFeed() {
        if (!followingLoaded || !videosLoaded) return;

        const feed = latestVideos.filter(video => {
            const creatorId = video.ownerUid || video.uid;

            return (
                creatorId &&
                followingIds.has(creatorId) &&
                video.status !== "deleted" &&
                video.status !== "draft"
            );
        });

        callback(feed);
    }

    const followingQuery = query(
        collection(db, TUBE_FOLLOW_COLLECTION),
        where("followerId", "==", user.uid)
    );

    const stopFollowing = onSnapshot(
        followingQuery,
        snapshot => {
            followingIds = new Set(
                snapshot.docs.map(item => item.data().creatorId)
                    .filter(Boolean)
            );

            followingLoaded = true;
            publishFeed();
        },
        onError
    );

    const videosQuery = query(
        collection(db, TUBE_COLLECTION),
        orderBy("createdAt", "desc"),
        limit(100)
    );

    const stopVideos = onSnapshot(
        videosQuery,
        snapshot => {
            latestVideos = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            videosLoaded = true;
            publishFeed();
        },
        onError
    );

    return function stopFollowingFeed() {
        stopFollowing();
        stopVideos();
    };
}


async function tubeGetFollowingVideos() {
    requireUser();

    const following = await tubeGetFollowingCreators();

    const followingIds = new Set(
        following
            .map(item => item.creatorId)
            .filter(Boolean)
    );

    if (!followingIds.size) return [];

    const snapshot = await getDocs(
        query(
            collection(db, TUBE_COLLECTION),
            orderBy("createdAt", "desc"),
            limit(100)
        )
    );

    return snapshot.docs
        .map(item => ({
            id: item.id,
            ...item.data()
        }))
        .filter(video => {
            const creatorId = video.ownerUid || video.uid;

            return (
                followingIds.has(creatorId) &&
                video.status !== "deleted" &&
                video.status !== "draft"
            );
        });
}


/* =====================================================
   16. NETRA REELS SERVICE
   COMPLETELY SEPARATE FROM NETRATUBE

   Reels videos: reels
   Reels comments: reels/{reelId}/comments
   Reels follows: reelSubscriptions

   Shared resources:
   Firebase Authentication
   Public profiles
   Cloudinary upload infrastructure

   Reels does not read or write the videos collection.
===================================================== */

const REELS_COLLECTION = "reels";
const REELS_FOLLOW_COLLECTION = "reelSubscriptions";

const REELS_MAX_VIDEO_SIZE = 50 * 1024 * 1024 * 1024;
const REELS_CHUNK_SIZE = 20 * 1024 * 1024;

const REELS_ALLOWED_VIDEO_TYPES = [
    "video/mp4",
    "video/webm",
    "video/quicktime"
];

const REELS_ALLOWED_CATEGORIES = [
    "Entertainment",
    "Education",
    "Music",
    "Gaming",
    "Technology",
    "News",
    "Sports",
    "Lifestyle",
    "Comedy",
    "Other"
];


/* -----------------------------------------------------
   16.1 REELS UPLOAD ID
----------------------------------------------------- */

function reelsCreateUploadId() {
    if (
        typeof crypto !== "undefined" &&
        typeof crypto.randomUUID === "function"
    ) {
        return crypto.randomUUID();
    }

    return (
        "netra-reel-" +
        Date.now().toString(36) +
        "-" +
        Math.random().toString(36).slice(2)
    );
}


/* -----------------------------------------------------
   16.2 UPLOAD REEL VIDEO

   Uses the shared low-level Cloudinary chunk uploader.
   Reels uploads go into their own Cloudinary folder.

   This function does NOT publish to NetraTube.
----------------------------------------------------- */

async function reelsUploadVideoFile(
    file,
    {
        signal = null,
        onProgress = null
    } = {}
) {
    const user = requireUser();

    if (!file) {
        throw new Error("Please select a Reel video.");
    }

    if (!REELS_ALLOWED_VIDEO_TYPES.includes(file.type)) {
        throw new Error("Please select an MP4, WebM or MOV video.");
    }

    if (file.size <= 0) {
        throw new Error("The selected Reel video is empty.");
    }

    if (file.size > REELS_MAX_VIDEO_SIZE) {
        throw new Error("Reels videos cannot exceed 100GB.");
    }

    if (signal?.aborted) {
        throw new Error("Reels upload was cancelled.");
    }

    const uploadId = reelsCreateUploadId();

    // Separate Cloudinary folder from NetraTube.
    const folder = `netra/${user.uid}/reels`;

    let uploadedBytes = 0;
    let finalResult = null;

    const totalChunks = Math.ceil(
        file.size / REELS_CHUNK_SIZE
    );

    for (
        let chunkIndex = 0;
        chunkIndex < totalChunks;
        chunkIndex++
    ) {
        if (signal?.aborted) {
            throw new Error("Reels upload was cancelled.");
        }

        const start = chunkIndex * REELS_CHUNK_SIZE;

        const end = Math.min(
            start + REELS_CHUNK_SIZE,
            file.size
        );

        const currentChunkSize = end - start;

        const result = await tubeUploadChunk({
            file,
            start,
            end,
            uploadId,
            folder,
            signal,

            onChunkProgress: loaded => {
                if (typeof onProgress !== "function") return;

                const totalUploaded = Math.min(
                    file.size,
                    uploadedBytes + loaded
                );

                const percentage = Math.min(
                    99,
                    Math.floor(
                        (totalUploaded / file.size) * 100
                    )
                );

                onProgress(percentage);
            }
        });

        uploadedBytes += currentChunkSize;

        if (result.secure_url) {
            finalResult = result;
        }

        if (typeof onProgress === "function") {
            onProgress(
                Math.min(
                    99,
                    Math.floor(
                        uploadedBytes / file.size * 100
                    )
                )
            );
        }
    }

    if (!finalResult?.secure_url) {
        throw new Error(
            "Cloudinary did not return the completed Reel video."
        );
    }

    if (typeof onProgress === "function") {
        onProgress(100);
    }

    return {
        videoUrl: finalResult.secure_url,
        publicId: finalResult.public_id || "",
        duration: Number(finalResult.duration || 0),
        format: finalResult.format || "",
        bytes: Number(finalResult.bytes || file.size),
        width: Number(finalResult.width || 0),
        height: Number(finalResult.height || 0)
    };
}


/* -----------------------------------------------------
   16.3 PUBLISH REEL

   Writes exclusively to the reels collection.
----------------------------------------------------- */

async function reelsPublishVideo({
    title = "",
    description = "",
    caption = "",
    category = "Other",
    file = null,
    signal = null,
    onProgress = null
} = {}) {
    const user = requireUser();

    const cleanTitle = cleanText(title, 150);
    const cleanDescription = cleanText(description, 5000);
    const cleanCaption = cleanText(caption, 3000);
    const cleanCategory = cleanText(category, 50);

    if (!file) {
        throw new Error("Select a video to upload.");
    }

    if (!cleanTitle && !cleanCaption) {
        throw new Error("Enter a title or caption for your Reel.");
    }

    if (!REELS_ALLOWED_CATEGORIES.includes(cleanCategory)) {
        throw new Error("Select a valid Reels category.");
    }

    const uploaded = await reelsUploadVideoFile(file, {
        signal,
        onProgress
    });

    const reelData = {
        title: cleanTitle || cleanCaption.slice(0, 150),
        description: cleanDescription,
        caption: cleanCaption || cleanTitle,
        category: cleanCategory,

        videoUrl: uploaded.videoUrl,
        thumbnailUrl: "",

        cloudinaryPublicId: uploaded.publicId,
        duration: uploaded.duration,
        format: uploaded.format,
        fileSize: uploaded.bytes,
        width: uploaded.width,
        height: uploaded.height,

        creator: getUserName(user),
        creatorPhoto: getProfileImage(user),

        ownerUid: user.uid,
        uid: user.uid,

        views: 0,
        likes: [],
        likeCount: 0,
        commentCount: 0,

        status: "published",

        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    };

    const reelRef = await addDoc(
        collection(db, REELS_COLLECTION),
        reelData
    );

    return {
        id: reelRef.id,
        ...reelData,
        videoUrl: uploaded.videoUrl
    };
}


/* -----------------------------------------------------
   16.4 LISTEN TO REELS FEED

   Reads exclusively from reels.
----------------------------------------------------- */

function reelsListenToVideos(
    callback,
    onError = console.error
) {
    const reelsQuery = query(
        collection(db, REELS_COLLECTION),
        orderBy("createdAt", "desc"),
        limit(100)
    );

    return onSnapshot(
        reelsQuery,
        snapshot => {
            const reels = snapshot.docs
                .map(item => ({
                    id: item.id,
                    ...item.data()
                }))
                .filter(reel =>
                    typeof reel.id === "string" &&
                    reel.id.length > 0 &&
                    reel.status !== "deleted" &&
                    reel.status !== "draft" &&
                    typeof reel.videoUrl === "string" &&
                    reel.videoUrl.trim().length > 0
                );

            if (typeof callback === "function") {
                callback(reels);
            }
        },
        error => {
            console.error(
                "NETRA Reels listener error:",
                error
            );

            if (typeof onError === "function") {
                onError(error);
            }
        }
    );
}


/* -----------------------------------------------------
   16.5 GET ONE REEL
----------------------------------------------------- */


async function reelsGetVideo(reelId) {
    if (!reelId) {
        throw new Error("A Reel ID is required.");
    }

    const snapshot = await getDoc(
        doc(db, REELS_COLLECTION, reelId)
    );

    if (!snapshot.exists()) {
        return null;
    }

    const reelData = snapshot.data();

    if (
        reelData.status === "deleted" ||
        reelData.status === "draft" ||
        typeof reelData.videoUrl !== "string" ||
        !reelData.videoUrl.trim()
    ) {
        return null;
    }

    return {
        id: snapshot.id,
        ...reelData
    };
}


/* -----------------------------------------------------
   16.6 RECORD REEL VIEW
----------------------------------------------------- */

async function reelsRecordView(reelId) {
    requireUser();

    if (!reelId) {
        throw new Error("A Reel ID is required.");
    }

    const reelRef = doc(db, REELS_COLLECTION, reelId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reelRef);

        if (!snapshot.exists()) {
            throw new Error("This Reel no longer exists.");
        }

        transaction.update(reelRef, {
            views: increment(1),
            updatedAt: serverTimestamp()
        });

        return true;
    });
}


/* -----------------------------------------------------
   16.7 LIKE OR UNLIKE REEL
----------------------------------------------------- */

async function reelsToggleLike(reelId) {
    const user = requireUser();

    if (!reelId) {
        throw new Error("A Reel ID is required.");
    }

    const reelRef = doc(db, REELS_COLLECTION, reelId);

    return runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reelRef);

        if (!snapshot.exists()) {
            throw new Error("This Reel no longer exists.");
        }

        const reel = snapshot.data();
        const likes = Array.isArray(reel.likes) ? reel.likes : [];

        const alreadyLiked = likes.includes(user.uid);

        transaction.update(reelRef, {
            likes: alreadyLiked
                ? arrayRemove(user.uid)
                : arrayUnion(user.uid),

            likeCount: increment(alreadyLiked ? -1 : 1),
            updatedAt: serverTimestamp()
        });

        return !alreadyLiked;
    });
}


/* -----------------------------------------------------
   16.8 LISTEN TO REEL COMMENTS
----------------------------------------------------- */

function reelsListenToComments(
    reelId,
    callback,
    onError = console.error
) {
    if (!reelId) {
        throw new Error("A Reel ID is required.");
    }

    return onSnapshot(
        query(
            collection(
                db,
                REELS_COLLECTION,
                reelId,
                "comments"
            ),
            orderBy("createdAt", "asc")
        ),
        snapshot => {
            callback(
                snapshot.docs.map(item => ({
                    id: item.id,
                    ...item.data()
                }))
            );
        },
        onError
    );
}


/* -----------------------------------------------------
   16.9 ADD REEL COMMENT
----------------------------------------------------- */

async function reelsAddComment(reelId, text) {
    const user = requireUser();
    const cleanComment = cleanText(text, 2000);

    if (!reelId) {
        throw new Error("A Reel ID is required.");
    }

    if (!cleanComment) {
        throw new Error("Write a comment first.");
    }

    const reelRef = doc(db, REELS_COLLECTION, reelId);

    const commentRef = doc(
        collection(
            db,
            REELS_COLLECTION,
            reelId,
            "comments"
        )
    );

    await runTransaction(db, async transaction => {
        const reel = await transaction.get(reelRef);

        if (!reel.exists()) {
            throw new Error("This Reel no longer exists.");
        }

        transaction.set(commentRef, {
            uid: user.uid,
            author: getUserName(user),
            authorPhoto: getProfileImage(user),
            text: cleanComment,
            createdAt: serverTimestamp()
        });

        transaction.update(reelRef, {
            commentCount: increment(1),
            updatedAt: serverTimestamp()
        });
    });

    return commentRef;
}


/* -----------------------------------------------------
   16.10 DELETE OWN REEL COMMENT
----------------------------------------------------- */

async function reelsDeleteComment(reelId, commentId) {
    const user = requireUser();

    if (!reelId || !commentId) {
        throw new Error("Reel ID and comment ID are required.");
    }

    const reelRef = doc(db, REELS_COLLECTION, reelId);

    const commentRef = doc(
        db,
        REELS_COLLECTION,
        reelId,
        "comments",
        commentId
    );

    return runTransaction(db, async transaction => {
        const comment = await transaction.get(commentRef);
        const reel = await transaction.get(reelRef);

        if (!comment.exists() || !reel.exists()) {
            throw new Error("Comment or Reel not found.");
        }

        if (comment.data().uid !== user.uid) {
            throw new Error("You can only delete your own comment.");
        }

        transaction.delete(commentRef);

        transaction.update(reelRef, {
            commentCount: increment(-1),
            updatedAt: serverTimestamp()
        });

        return true;
    });
}


/* -----------------------------------------------------
   16.11 LISTEN TO MY REELS
----------------------------------------------------- */

function reelsListenToMyVideos(
    callback,
    onError = console.error
) {
    const user = requireUser();

    const reelsQuery = query(
        collection(db, REELS_COLLECTION),
        where("ownerUid", "==", user.uid),
        orderBy("createdAt", "desc")
    );

    return onSnapshot(
        reelsQuery,
        snapshot => {
            callback(
                snapshot.docs
                    .map(item => ({
                        id: item.id,
                        ...item.data()
                    }))
                    .filter(reel => reel.status !== "deleted")
            );
        },
        onError
    );
}


/* -----------------------------------------------------
   16.12 DELETE OWN REEL
----------------------------------------------------- */

async function reelsDeleteOwnVideo(reelId) {
    const user = requireUser();

    if (!reelId) {
        throw new Error("A Reel ID is required.");
    }

    const reelRef = doc(db, REELS_COLLECTION, reelId);
    const snapshot = await getDoc(reelRef);

    if (!snapshot.exists()) {
        throw new Error("Reel not found.");
    }

    const reel = snapshot.data();
    const ownerId = reel.ownerUid || reel.uid;

    if (ownerId !== user.uid) {
        throw new Error("You can only delete your own Reels.");
    }

    await deleteDoc(reelRef);

    return true;
}


/* =====================================================
   16.13 REELS CREATOR FOLLOW SYSTEM

   Uses reelSubscriptions, NOT creatorSubscriptions.
===================================================== */

function reelsGetSubscriptionId(followerId, creatorId) {
    return `${followerId}_${creatorId}`;
}


async function reelsToggleCreatorSubscription(creatorId) {
    const user = requireUser();

    if (!creatorId) {
        throw new Error("A creator ID is required.");
    }

    if (creatorId === user.uid) {
        throw new Error("You cannot follow yourself.");
    }

    const creatorProfile = await netraGetPublicProfile(creatorId);

    if (!creatorProfile) {
        throw new Error("This creator could not be found.");
    }

    const subscriptionId = reelsGetSubscriptionId(
        user.uid,
        creatorId
    );

    const subscriptionRef = doc(
        db,
        REELS_FOLLOW_COLLECTION,
        subscriptionId
    );

    return runTransaction(db, async transaction => {
        const existing = await transaction.get(subscriptionRef);

        if (existing.exists()) {
            transaction.delete(subscriptionRef);

            return {
                following: false,
                creatorId
            };
        }

        transaction.set(subscriptionRef, {
            followerId: user.uid,
            creatorId,

            followerName: getUserName(user),
            followerPhoto: getProfileImage(user),

            creatorName:
                creatorProfile.name ||
                creatorProfile.username ||
                "Netra Creator",

            creatorPhoto: creatorProfile.profileImage || "",

            createdAt: serverTimestamp()
        });

        return {
            following: true,
            creatorId
        };
    });
}


async function reelsIsFollowingCreator(creatorId) {
    const user = requireUser();

    if (!creatorId) {
        throw new Error("A creator ID is required.");
    }

    if (creatorId === user.uid) return false;

    const subscriptionId = reelsGetSubscriptionId(
        user.uid,
        creatorId
    );

    const snapshot = await getDoc(
        doc(db, REELS_FOLLOW_COLLECTION, subscriptionId)
    );

    return snapshot.exists();
}


async function reelsGetFollowingCreators() {
    const user = requireUser();

    const snapshot = await getDocs(
        query(
            collection(db, REELS_FOLLOW_COLLECTION),
            where("followerId", "==", user.uid)
        )
    );

    return snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
    }));
}


async function reelsGetCreatorFollowers(creatorId) {
    if (!creatorId) {
        throw new Error("A creator ID is required.");
    }

    const snapshot = await getDocs(
        query(
            collection(db, REELS_FOLLOW_COLLECTION),
            where("creatorId", "==", creatorId)
        )
    );

    return snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
    }));
}


function reelsListenToCreatorFollowers(
    creatorId,
    callback,
    onError = console.error
) {
    if (!creatorId) {
        throw new Error("A creator ID is required.");
    }

    return onSnapshot(
        query(
            collection(db, REELS_FOLLOW_COLLECTION),
            where("creatorId", "==", creatorId)
        ),
        snapshot => {
            callback(
                snapshot.docs.map(item => ({
                    id: item.id,
                    ...item.data()
                }))
            );
        },
        onError
    );
}


function reelsListenToFollowingCreators(
    callback,
    onError = console.error
) {
    const user = requireUser();

    return onSnapshot(
        query(
            collection(db, REELS_FOLLOW_COLLECTION),
            where("followerId", "==", user.uid)
        ),
        snapshot => {
            callback(
                snapshot.docs.map(item => ({
                    id: item.id,
                    ...item.data()
                }))
            );
        },
        onError
    );
}


/* -----------------------------------------------------
   16.14 REELS FOLLOWING FEED
----------------------------------------------------- */

function reelsListenToFollowingVideos(
    callback,
    onError = console.error
) {
    const user = requireUser();

    let followingIds = new Set();
    let latestReels = [];
    let followingLoaded = false;
    let reelsLoaded = false;

    function publishFeed() {
        if (!followingLoaded || !reelsLoaded) return;

        const feed = latestReels.filter(reel => {
            const creatorId = reel.ownerUid || reel.uid;

            return (
                creatorId &&
                followingIds.has(creatorId) &&
                reel.status !== "deleted" &&
                reel.status !== "draft"
            );
        });

        callback(feed);
    }

    const followingQuery = query(
        collection(db, REELS_FOLLOW_COLLECTION),
        where("followerId", "==", user.uid)
    );

    const stopFollowing = onSnapshot(
        followingQuery,
        snapshot => {
            followingIds = new Set(
                snapshot.docs
                    .map(item => item.data().creatorId)
                    .filter(Boolean)
            );

            followingLoaded = true;
            publishFeed();
        },
        onError
    );

    const reelsQuery = query(
        collection(db, REELS_COLLECTION),
        orderBy("createdAt", "desc"),
        limit(100)
    );

    const stopReels = onSnapshot(
        reelsQuery,
        snapshot => {
            latestReels = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            reelsLoaded = true;
            publishFeed();
        },
        onError
    );

    return function stopReelsFollowingFeed() {
        stopFollowing();
        stopReels();
    };
}


async function reelsGetFollowingVideos() {
    requireUser();

    const following = await reelsGetFollowingCreators();

    const followingIds = new Set(
        following
            .map(item => item.creatorId)
            .filter(Boolean)
    );

    if (!followingIds.size) return [];

    const snapshot = await getDocs(
        query(
            collection(db, REELS_COLLECTION),
            orderBy("createdAt", "desc"),
            limit(100)
        )
    );

    return snapshot.docs
        .map(item => ({
            id: item.id,
            ...item.data()
        }))
        .filter(reel => {
            const creatorId = reel.ownerUid || reel.uid;

            return (
                followingIds.has(creatorId) &&
                reel.status !== "deleted" &&
                reel.status !== "draft"
            );
        });
}


/* =====================================================
   17. CENTRAL NETRA API
===================================================== */

const Netra = {
    app,
    auth,
    db,

    // Authentication
    registerUser,
    loginUser,
    logoutUser,
    watchLoginStatus,
    persistenceReady,

    // Profiles
    getUserName,
    getProfileImage,
    getSavedProfile,
    updateProfileDisplay,
    saveUserData,
    getUserData,
    getCurrentUserProfile,
    listenToUserProfile,
    syncPublicProfile,

    // Friends API
    friends: {
        searchPublicProfiles: netraSearchMembers,
        getPublicProfile: netraGetPublicProfile,
        sendFriendRequest: netraSendFriendRequest,
        getFriends: netraGetFriends,
        getIncomingFriendRequests: netraGetIncomingFriendRequests,
        getSentFriendRequests: netraGetSentFriendRequests,
        getFriendSuggestions: netraGetFriendSuggestions,
        acceptFriendRequest: netraAcceptFriendRequest,
        declineFriendRequest: netraDeclineFriendRequest,
        cancelFriendRequest: netraCancelFriendRequest,
        removeFriend: netraRemoveFriend
    },

    // Direct Friends functions
    netraSearchMembers,
    netraGetPublicProfile,
    netraSendFriendRequest,
    netraGetFriendsData,
    netraAcceptFriendRequest,
    netraDeclineFriendRequest,
    netraCancelFriendRequest,
    netraRemoveFriend,

    // Theme
    applySavedTheme,

    // Cloudinary
    uploadMedia,

    // Posts
    createPost,
    listenToPosts,
    togglePostLike,
    addPostComment,
    repostPost,
    deleteOwnPost,

    // Stories
    createStory,
    listenToStories,
    toggleStoryLike,
    addStoryComment,
    repostStory,
    deleteOwnStory,
    isStoryActive,

    // NETRA NEWS API
    news: {
        createArticle: newsCreateArticle,
        listenToArticles: newsListenToArticles,
        toggleLike: newsToggleLike,
        toggleSaved: newsToggleSaved,
        getSavedIds: newsGetSavedIds,
        deleteArticle: newsDeleteArticle,
        recordView: newsRecordView,
        listenToComments: newsListenToComments,
        addComment: newsAddComment,
        deleteComment: newsDeleteComment,
        listenToTrending: newsListenToTrending,
        listenToPopular: newsListenToPopular,
        getRecommendations: newsGetRecommendations
    },

    // NETRATUBE API
    tube: {
        publishVideo: tubePublishVideo,
        listenToVideos: tubeListenToVideos,
        getVideo: tubeGetVideo,
        recordView: tubeRecordView,
        toggleLike: tubeToggleLike,
        listenToComments: tubeListenToComments,
        addComment: tubeAddComment,

        saveLibraryItem: tubeSaveLibraryItem,
        removeLibraryItem: tubeRemoveLibraryItem,
        getLibrary: tubeGetLibrary,

        listenToMyVideos: tubeListenToMyVideos,
        deleteOwnVideo: tubeDeleteOwnVideo,

        // NetraTube Creator Follow / Unfollow
        toggleCreatorSubscription: tubeToggleCreatorSubscription,
        isFollowingCreator: tubeIsFollowingCreator,
        getFollowingCreators: tubeGetFollowingCreators,
        getCreatorFollowers: tubeGetCreatorFollowers,
        listenToCreatorFollowers: tubeListenToCreatorFollowers,
        listenToFollowingCreators: tubeListenToFollowingCreators,

        // NetraTube Following Feed
        listenToFollowingVideos: tubeListenToFollowingVideos,
        getFollowingVideos: tubeGetFollowingVideos
    },

    // NETRA REELS API
    reels: {
        uploadVideoFile: reelsUploadVideoFile,
        publishVideo: reelsPublishVideo,

        listenToVideos: reelsListenToVideos,
        getVideo: reelsGetVideo,

        recordView: reelsRecordView,
        toggleLike: reelsToggleLike,

        listenToComments: reelsListenToComments,
        addComment: reelsAddComment,
        deleteComment: reelsDeleteComment,

        listenToMyVideos: reelsListenToMyVideos,
        deleteOwnVideo: reelsDeleteOwnVideo,

        // Independent Reels creator following
        toggleCreatorSubscription: reelsToggleCreatorSubscription,
        isFollowingCreator: reelsIsFollowingCreator,
        getFollowingCreators: reelsGetFollowingCreators,
        getCreatorFollowers: reelsGetCreatorFollowers,
        listenToCreatorFollowers: reelsListenToCreatorFollowers,
        listenToFollowingCreators: reelsListenToFollowingCreators,

        // Independent Reels following feed
        listenToFollowingVideos: reelsListenToFollowingVideos,
        getFollowingVideos: reelsGetFollowingVideos
    },

    // Helpers
    showNotice,
    escapeHTML,

    // Firestore tools
    firestore: {
        doc,
        setDoc,
        getDoc,
        getDocs,
        addDoc,
        deleteDoc,
        updateDoc,
        collection,
        query,
        orderBy,
        onSnapshot,
        serverTimestamp,
        arrayUnion,
        arrayRemove,
        increment,
        where,
        limit,
        writeBatch,
        runTransaction
    }
};

window.Netra = Netra;


/* =====================================================
   18. AUTHENTICATION INITIALIZATION
===================================================== */

let authReadyResolve;

Netra.authReady = new Promise(resolve => {
    authReadyResolve = resolve;
});

let firstAuthEvent = true;

watchLoginStatus(async firebaseUser => {
    try {
        await persistenceReady;

        if (firebaseUser) {
            const profile = await getUserData(firebaseUser.uid);

            let currentProfile;

            if (profile) {
                currentProfile = {
                    ...getSavedProfile(firebaseUser),
                    ...profile,
                    uid: firebaseUser.uid
                };
            } else {
                currentProfile = getSavedProfile(firebaseUser);

                if (!currentProfile.name) {
                    currentProfile.name =
                        firebaseUser.displayName ||
                        firebaseUser.email?.split("@")[0] ||
                        "Netra Member";
                }

                currentProfile.uid = firebaseUser.uid;
            }

            cacheUserProfile(firebaseUser.uid, currentProfile);
            updateProfileDisplay();

            try {
                await syncPublicProfile(currentProfile);
            } catch (error) {
                console.error(
                    "NETRA public profile sync error:",
                    error
                );
            }

        } else {
            [
                "topProfile",
                "composerAvatar",
                "accountAvatar",
                "profileAvatar"
            ].forEach(id => {
                const element = document.getElementById(id);

                if (element) {
                    element.textContent = "";
                    element.removeAttribute("title");
                }
            });
        }

    } catch (error) {
        console.error(
            "NETRA account initialization error:",
            error
        );

    } finally {
        if (firstAuthEvent) {
            firstAuthEvent = false;
            authReadyResolve(firebaseUser || null);
        }

        window.dispatchEvent(
            new CustomEvent("netraAuthChanged", {
                detail: {
                    uid: firebaseUser?.uid || null,
                    user: firebaseUser || null
                }
            })
        );
    }
});


/* =====================================================
   19. THEME INITIALIZATION
===================================================== */

if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        applySavedTheme,
        { once: true }
    );
} else {
    applySavedTheme();
}

window.addEventListener("storage", event => {
    if (event.key === "netra-theme") {
        applySavedTheme();
    }
});

window.addEventListener("focus", applySavedTheme);
window.addEventListener("pageshow", applySavedTheme);


/* =====================================================
   20. NETRA READY EVENT
===================================================== */

window.dispatchEvent(
    new CustomEvent("netraReady", {
        detail: {
            Netra: window.Netra
        }
    })
);

console.info("NETRA Central JavaScript loaded successfully.");
