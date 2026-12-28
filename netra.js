

/* =====================================================
   NETRA CENTRAL JAVASCRIPT
   Firebase Authentication + Firestore + Cloudinary

   CENTRAL SERVICES:
   Authentication
   Profiles
   Posts
   Stories
   Friends
   Notifications
   Media Uploads
   Theme
===================================================== */

import {
    initializeApp,
    getApps,
    getApp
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
    apiKey: "AIzaSyDItW3LgHzZOpBAjdeNkUufSKJXzoGX2AE",
    authDomain: "netra-7f36c.firebaseapp.com",
    databaseURL: "https://netra-7f36c-default-rtdb.firebaseio.com",
    projectId: "netra-7f36c",
    storageBucket: "netra-7f36c.firebasestorage.app",
    messagingSenderId: "60996646629",
    appId: "1:60996646629:web:9de16973fbad74dcf2c60c"
};

const app = getApps().length
    ? getApp()
    : initializeApp(firebaseConfig);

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

const MAX_IMAGE_SIZE = 25 * 1024 * 1024;
const MAX_VIDEO_SIZE = 100 * 1024 * 1024;


/* =====================================================
   4. GLOBAL HELPERS
===================================================== */

function requireUser() {
    const user = auth.currentUser;

    if (!user) {
        throw new Error("Please sign in to continue.");
    }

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
            localStorage.getItem(
                getProfileStorageKey(user.uid)
            ) || "{}"
        ) || {};

    } catch (error) {
        console.error(
            "NETRA profile storage error:",
            error
        );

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
        console.error(
            "NETRA profile cache error:",
            error
        );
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

    return (
        profile.name ||
        profile.displayName ||
        user.displayName ||
        user.email?.split("@")[0] ||
        "Netra Member"
    );
}


/*
   Get the profile photo from available profile fields.

   This supports older NETRA profile field names too.
*/

function getProfileImage(user = auth.currentUser) {
    if (!user) return "";

    const profile = getSavedProfile(user);

    return (
        profile.profileImage ||
        profile.photoURL ||
        profile.photoUrl ||
        profile.avatar ||
        user.photoURL ||
        ""
    );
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

    const initial =
        name.trim().charAt(0).toUpperCase() || "N";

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

    document.body.classList.toggle(
        "dark",
        theme === "dark"
    );

    document.body.classList.toggle(
        "light",
        theme === "light"
    );
}


/* =====================================================
   7. PUBLIC PROFILE DIRECTORY
===================================================== */

async function syncPublicProfile(profile = {}) {
    const user = requireUser();

    const profileRef = doc(
        db,
        "publicProfiles",
        user.uid
    );

    const existing = await getDoc(profileRef);

    const existingData = existing.exists()
        ? existing.data()
        : {};

    /*
       Do not overwrite an existing profile photo
       with an empty value.
    */

    const profileImage = cleanText(
        profile.profileImage ||
        profile.photoURL ||
        profile.photoUrl ||
        profile.avatar ||
        existingData.profileImage ||
        existingData.photoURL ||
        existingData.photoUrl ||
        existingData.avatar ||
        user.photoURL ||
        "",
        2000
    );

    const publicProfile = {
        uid: user.uid,

        name: cleanText(
            profile.name ||
            profile.displayName ||
            existingData.name ||
            user.displayName ||
            user.email?.split("@")[0] ||
            "Netra Member",
            100
        ),

        username: cleanText(
            profile.username ||
            existingData.username ||
            "",
            30
        )
            .replace(/^@/, "")
            .toLowerCase(),

        profileImage,

        createdAt: existing.exists()
            ? (
                existingData.createdAt ||
                serverTimestamp()
            )
            : serverTimestamp(),

        updatedAt: serverTimestamp()
    };

    await setDoc(
        profileRef,
        publicProfile,
        { merge: true }
    );

    return publicProfile;
}


/* =====================================================
   8. AUTHENTICATION
===================================================== */

async function registerUser(
    name,
    email,
    password,
    extraData = {}
) {
    await persistenceReady;

    const cleanName = cleanText(name, 100);

    const cleanEmail = cleanText(
        email,
        254
    ).toLowerCase();

    if (!cleanName) {
        throw new Error("Please enter your name.");
    }

    if (!cleanEmail) {
        throw new Error("Please enter your email address.");
    }

    if (String(password || "").length < 6) {
        throw new Error(
            "Your password must contain at least 6 characters."
        );
    }

    const credential = await createUserWithEmailAndPassword(
        auth,
        cleanEmail,
        password
    );

    const user = credential.user;

    try {
        await updateProfile(user, {
            displayName: cleanName
        });

        const profile = {
            uid: user.uid,
            name: cleanName,

            username: cleanText(
                extraData.username || "",
                30
            )
                .replace(/^@/, "")
                .toLowerCase(),

            email: user.email || cleanEmail,

            dateOfBirth: cleanText(
                extraData.dateOfBirth || "",
                20
            ),

            gender: cleanText(
                extraData.gender || "",
                30
            ),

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

        await setDoc(
            doc(db, "users", user.uid),
            profile
        );

        const cachedProfile = {
            ...profile,
            createdAt: null,
            updatedAt: null
        };

        cacheUserProfile(
            user.uid,
            cachedProfile
        );

        try {
            await syncPublicProfile(cachedProfile);

        } catch (error) {
            console.error(
                "NETRA public profile creation error:",
                error
            );
        }

        return user;

    } catch (error) {
        console.error(
            "NETRA profile creation error:",
            error
        );

        throw new Error(
            "Your NETRA account was created, but your profile could not be saved. " +
            "Please check your internet connection and Firestore permissions. " +
            "Details: " + (error.message || "Unknown error")
        );
    }
}


async function loginUser(email, password) {
    await persistenceReady;

    const cleanEmail = cleanText(
        email,
        254
    ).toLowerCase();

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
    return onAuthStateChanged(
        auth,
        callback
    );
}


/* =====================================================
   9. USER DATABASE
===================================================== */

async function saveUserData(uid, data) {
    const user = requireUser();

    if (uid !== user.uid) {
        throw new Error(
            "You cannot edit another account's profile."
        );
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

    cacheUserProfile(
        user.uid,
        updatedProfile
    );

    if (safeData.name) {
        await updateProfile(user, {
            displayName: cleanText(
                safeData.name,
                100
            )
        });
    }

    updateProfileDisplay();

    try {
        await syncPublicProfile(updatedProfile);

    } catch (error) {
        console.error(
            "NETRA public profile update error:",
            error
        );
    }

    return true;
}


async function getUserData(uid) {
    if (!uid) {
        throw new Error("A user ID is required.");
    }

    const snapshot = await getDoc(
        doc(db, "users", uid)
    );

    return snapshot.exists()
        ? snapshot.data()
        : null;
}


async function getCurrentUserProfile() {
    const user = requireUser();

    const firestoreProfile = await getUserData(
        user.uid
    );

    if (firestoreProfile) {
        const mergedProfile = {
            ...getSavedProfile(user),
            ...firestoreProfile,
            uid: user.uid
        };

        cacheUserProfile(
            user.uid,
            mergedProfile
        );

        return mergedProfile;
    }

    return getSavedProfile(user);
}


function listenToUserProfile(
    uid,
    callback,
    onError = console.error
) {
    if (!uid) {
        throw new Error("A user ID is required.");
    }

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

async function uploadMedia(
    file,
    folder = "uploads"
) {
    const user = requireUser();

    if (!file) {
        throw new Error("Please select a file.");
    }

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
        throw new Error(
            "Unsupported image or video file."
        );
    }

    const isVideo = file.type.startsWith("video/");

    const maximumSize = isVideo
        ? MAX_VIDEO_SIZE
        : MAX_IMAGE_SIZE;

    if (file.size > maximumSize) {
        throw new Error(
            isVideo
                ? "Video size cannot exceed 100MB."
                : "Image size cannot exceed 25MB."
        );
    }

    const safeFolder = String(folder)
        .replace(/[^a-zA-Z0-9_-]/g, "")
        .slice(0, 50) || "uploads";

    const formData = new FormData();

    formData.append("file", file);

    formData.append(
        "upload_preset",
        CLOUDINARY_UPLOAD_PRESET
    );

    formData.append(
        "folder",
        `netra/${user.uid}/${safeFolder}`
    );

    const url =
        `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/auto/upload`;

    const response = await fetch(url, {
        method: "POST",
        body: formData
    });

    const result = await response.json();

    if (!response.ok || !result.secure_url) {
        console.error(
            "Cloudinary error:",
            result
        );

        throw new Error(
            result.error?.message ||
            "Media upload failed."
        );
    }

    return result.secure_url;
}


/* =====================================================
   11. NOTIFICATION SYSTEM
===================================================== */


/* =====================================================
   11. NOTIFICATION SYSTEM
   Optimized to avoid composite Firestore indexes
===================================================== */

const ALLOWED_NOTIFICATION_TYPES = [
    "likes",
    "comments",
    "follows",
    "friendRequests",
    "friendAccepted",
    "messages",
    "groups",
    "other"
];

const ALLOWED_NOTIFICATION_PAGES = [
    "HomePage.html",
    "Friendspage.html",
    "Messagner.html",
    "Group page.html",
    "Profile Page.html"
];


/* CREATE NOTIFICATION */

async function createNotification({
    recipientId,
    type = "other",
    title = "",
    message = "",
    targetPage = "HomePage.html",
    targetId = "",
    requestId = ""
} = {}) {
    const user = requireUser();

    if (!recipientId || recipientId === user.uid) {
        return null;
    }

    if (!ALLOWED_NOTIFICATION_TYPES.includes(type)) {
        throw new Error("Invalid notification type.");
    }

    if (!ALLOWED_NOTIFICATION_PAGES.includes(targetPage)) {
        throw new Error("Invalid notification destination.");
    }

    const notification = {
        recipientId: cleanText(recipientId, 128),
        senderId: user.uid,
        senderName: cleanText(getUserName(user), 100),
        senderPhoto: cleanText(getProfileImage(user), 2000),
        type,
        title: cleanText(title, 160),
        message: cleanText(message, 500),
        targetPage,
        targetId: cleanText(targetId, 200),
        read: false,
        createdAt: serverTimestamp()
    };

    if (requestId) {
        notification.requestId = cleanText(requestId, 200);
    }

    return addDoc(
        collection(db, "notifications"),
        notification
    );
}


async function safelyCreateNotification(data) {
    try {
        return await createNotification(data);
    } catch (error) {
        console.error(
            "NETRA notification creation error:",
            error
        );
        return null;
    }
}


/* SORT NOTIFICATIONS NEWEST FIRST */

function sortNotificationsNewestFirst(items) {
    return [...items].sort((a, b) => {
        const getTime = value => {
            if (!value) return 0;

            if (typeof value.toMillis === "function") {
                return value.toMillis();
            }

            if (typeof value.toDate === "function") {
                return value.toDate().getTime();
            }

            const date = new Date(value).getTime();

            return Number.isFinite(date) ? date : 0;
        };

        return getTime(b.createdAt) - getTime(a.createdAt);
    });
}


/* REAL-TIME NOTIFICATION LISTENER */

function listenToNotifications(
    callback,
    onError = console.error
) {
    const user = requireUser();

    const notificationsQuery = query(
        collection(db, "notifications"),
        where("recipientId", "==", user.uid)
    );

    return onSnapshot(
        notificationsQuery,

        snapshot => {
            const notifications = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            callback(
                sortNotificationsNewestFirst(notifications)
            );
        },

        error => {
            console.error(
                "NETRA notification listener error:",
                error
            );

            onError(error);
        }
    );
}


/* MARK ONE NOTIFICATION AS READ */

async function markNotificationRead(notificationId) {
    const user = requireUser();

    if (!notificationId) {
        throw new Error("Notification ID is required.");
    }

    const notificationRef = doc(
        db,
        "notifications",
        notificationId
    );

    const snapshot = await getDoc(notificationRef);

    if (!snapshot.exists()) {
        throw new Error("Notification not found.");
    }

    if (snapshot.data().recipientId !== user.uid) {
        throw new Error(
            "You cannot update this notification."
        );
    }

    if (snapshot.data().read === true) {
        return true;
    }

    await updateDoc(notificationRef, {
        read: true,
        readAt: serverTimestamp()
    });

    return true;
}


/* MARK ALL NOTIFICATIONS AS READ */

async function markAllNotificationsRead() {
    const user = requireUser();

    const notificationsQuery = query(
        collection(db, "notifications"),
        where("recipientId", "==", user.uid)
    );

    const snapshot = await getDocs(notificationsQuery);

    const unreadDocuments = snapshot.docs.filter(
        item => item.data().read !== true
    );

    if (!unreadDocuments.length) {
        return 0;
    }

    let batch = writeBatch(db);
    let batchCount = 0;
    let updatedCount = 0;

    for (const item of unreadDocuments) {
        batch.update(item.ref, {
            read: true,
            readAt: serverTimestamp()
        });

        batchCount++;
        updatedCount++;

        if (batchCount === 500) {
            await batch.commit();

            batch = writeBatch(db);
            batchCount = 0;
        }
    }

    if (batchCount > 0) {
        await batch.commit();
    }

    return updatedCount;
}


/* DELETE ONE NOTIFICATION */

async function deleteNotification(notificationId) {
    const user = requireUser();

    if (!notificationId) {
        throw new Error("Notification ID is required.");
    }

    const notificationRef = doc(
        db,
        "notifications",
        notificationId
    );

    const snapshot = await getDoc(notificationRef);

    if (!snapshot.exists()) {
        return true;
    }

    if (snapshot.data().recipientId !== user.uid) {
        throw new Error(
            "You cannot delete this notification."
        );
    }

    await deleteDoc(notificationRef);

    return true;
}


/* GET UNREAD NOTIFICATION COUNT */

async function getUnreadNotificationCount() {
    const user = requireUser();

    const notificationsQuery = query(
        collection(db, "notifications"),
        where("recipientId", "==", user.uid)
    );

    const snapshot = await getDocs(notificationsQuery);

    return snapshot.docs.filter(
        item => item.data().read !== true
    ).length;
}


/* REAL-TIME UNREAD NOTIFICATION COUNTER */

function listenToUnreadNotificationCount(
    callback,
    onError = console.error
) {
    if (typeof callback !== "function") {
        throw new Error(
            "A notification count callback is required."
        );
    }

    const user = requireUser();

    const notificationsQuery = query(
        collection(db, "notifications"),
        where("recipientId", "==", user.uid)
    );

    return onSnapshot(
        notificationsQuery,

        snapshot => {
            const unreadCount = snapshot.docs.filter(
                item => item.data().read !== true
            ).length;

            callback(unreadCount);
        },

        error => {
            console.error(
                "NETRA unread notification listener error:",
                error
            );

            onError(error);
        }
    );
}


/* =====================================================
   12. POSTS
===================================================== */

async function createPost({
    text = "",
    file = null,
    repostedFrom = null
} = {}) {
    const user = requireUser();

    const cleanPostText = cleanText(
        text,
        10000
    );

    if (!cleanPostText && !file) {
        throw new Error(
            "Write something or select media."
        );
    }

    const mediaUrl = file
        ? await uploadMedia(file, "posts")
        : null;

    return addDoc(
        collection(db, "posts"),
        {
            uid: user.uid,
            author: getUserName(user),
            authorPhoto: getProfileImage(user),

            text: cleanPostText,
            mediaUrl,

            mediaType: file
                ? (
                    file.type.startsWith("video/")
                        ? "video"
                        : "image"
                )
                : "",

            likes: [],
            comments: [],
            reposts: 0,
            repostedFrom,

            createdAt: serverTimestamp()
        }
    );
}


function listenToPosts(
    callback,
    onError = console.error
) {
    const postsQuery = query(
        collection(db, "posts"),
        orderBy("createdAt", "desc")
    );

    return onSnapshot(
        postsQuery,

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


async function togglePostLike(postId) {
    const user = requireUser();

    const postRef = doc(
        db,
        "posts",
        postId
    );

    const result = await runTransaction(
        db,
        async transaction => {
            const snapshot = await transaction.get(
                postRef
            );

            if (!snapshot.exists()) {
                throw new Error(
                    "Post no longer exists."
                );
            }

            const post = snapshot.data();
            const likes = post.likes || [];

            if (likes.includes(user.uid)) {
                transaction.update(postRef, {
                    likes: arrayRemove(user.uid)
                });

                return {
                    liked: false,
                    ownerId: post.uid
                };
            }

            transaction.update(postRef, {
                likes: arrayUnion(user.uid)
            });

            return {
                liked: true,
                ownerId: post.uid
            };
        }
    );

    if (result.liked) {
        await safelyCreateNotification({
            recipientId: result.ownerId,
            type: "likes",

            title: `${getUserName(user)} liked your post`,

            message: "Someone liked your post on NETRA.",

            targetPage: "HomePage.html",
            targetId: postId
        });
    }

    return result;
}


async function addPostComment(postId, text) {
    const user = requireUser();

    const cleanComment = cleanText(
        text,
        2000
    );

    if (!cleanComment) {
        throw new Error("Write a comment first.");
    }

    const postRef = doc(
        db,
        "posts",
        postId
    );

    const postSnapshot = await getDoc(postRef);

    if (!postSnapshot.exists()) {
        throw new Error("Post no longer exists.");
    }

    const post = postSnapshot.data();

    await updateDoc(postRef, {
        comments: arrayUnion({
            uid: user.uid,
            author: getUserName(user),
            authorPhoto: getProfileImage(user),
            text: cleanComment,
            createdAt: new Date().toISOString()
        })
    });

    await safelyCreateNotification({
        recipientId: post.uid,
        type: "comments",

        title: `${getUserName(user)} commented on your post`,

        message: cleanComment,

        targetPage: "HomePage.html",
        targetId: postId
    });

    return true;
}


async function repostPost(postId) {
    const user = requireUser();

    const originalRef = doc(
        db,
        "posts",
        postId
    );

    return runTransaction(
        db,
        async transaction => {
            const snapshot = await transaction.get(
                originalRef
            );

            if (!snapshot.exists()) {
                throw new Error(
                    "This post no longer exists."
                );
            }

            const original = snapshot.data();

            const newPostRef = doc(
                collection(db, "posts")
            );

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
        }
    );
}


async function deleteOwnPost(postId) {
    const user = requireUser();

    const postRef = doc(
        db,
        "posts",
        postId
    );

    const snapshot = await getDoc(postRef);

    if (!snapshot.exists()) {
        throw new Error("Post not found.");
    }

    if (snapshot.data().uid !== user.uid) {
        throw new Error(
            "You can only delete your own post."
        );
    }

    return deleteDoc(postRef);
}


/* =====================================================
   13. STORIES
===================================================== */

/*
   Cache author profile photos to avoid repeatedly
   requesting the same profile for every story.
*/

const storyProfileCache = new Map();


/*
   Retrieve a story author's profile.

   Public profile is checked first.
   The users collection is used as a fallback.
*/

async function getStoryAuthorProfile(uid) {
    if (!uid) return null;

    try {
        const publicSnapshot = await getDoc(
            doc(db, "publicProfiles", uid)
        );

        if (publicSnapshot.exists()) {
            const profile = publicSnapshot.data();

            return {
                ...profile,
                uid,

                profileImage:
                    profile.profileImage ||
                    profile.photoURL ||
                    profile.photoUrl ||
                    profile.avatar ||
                    ""
            };
        }

    } catch (error) {
        console.warn(
            "NETRA public story profile lookup failed:",
            error
        );
    }

    try {
        const userSnapshot = await getDoc(
            doc(db, "users", uid)
        );

        if (userSnapshot.exists()) {
            const profile = userSnapshot.data();

            return {
                ...profile,
                uid,

                profileImage:
                    profile.profileImage ||
                    profile.photoURL ||
                    profile.photoUrl ||
                    profile.avatar ||
                    ""
            };
        }

    } catch (error) {
        console.warn(
            "NETRA private story profile lookup failed:",
            error
        );
    }

    return null;
}


/*
   Get the actual profile photo of a story author.

   Never use the story media as the profile avatar.
*/

async function getStoryAuthorPhoto(story) {
    if (!story) return "";

    const savedPhoto =
        story.authorPhoto ||
        story.authorProfileImage ||
        story.profileImage ||
        "";

    if (savedPhoto) {
        return savedPhoto;
    }

    const uid =
        story.uid ||
        story.authorUid ||
        story.ownerUid;

    if (!uid) return "";

    if (storyProfileCache.has(uid)) {
        return storyProfileCache.get(uid);
    }

    try {
        const profile = await getStoryAuthorProfile(uid);

        const photo =
            profile?.profileImage ||
            profile?.photoURL ||
            profile?.photoUrl ||
            profile?.avatar ||
            "";

        storyProfileCache.set(uid, photo);

        return photo;

    } catch (error) {
        console.error(
            "NETRA story author photo error:",
            error
        );

        return "";
    }
}


/*
   Check whether a story is still active.
*/

function isStoryActive(story) {
    if (!story) return false;

    const expiry = story.expiresAt;

    if (expiry) {
        const expiryTime =
            typeof expiry.toMillis === "function"
                ? expiry.toMillis()
                : new Date(expiry).getTime();

        return Number.isFinite(expiryTime) &&
            expiryTime > Date.now();
    }

    const createdAt = story.createdAt;

    if (!createdAt) return false;

    const createdTime =
        typeof createdAt.toMillis === "function"
            ? createdAt.toMillis()
            : new Date(createdAt).getTime();

    return Number.isFinite(createdTime) &&
        createdTime + 24 * 60 * 60 * 1000 > Date.now();
}


/*
   Create a story.

   The author's latest profile photo is retrieved
   before the story is saved.
*/

async function createStory({
    text = "",
    file = null
} = {}) {
    const user = requireUser();

    const cleanStoryText = cleanText(
        text,
        3000
    );

    if (!cleanStoryText && !file) {
        throw new Error(
            "Write a status or select media."
        );
    }

    let profile = getSavedProfile(user);

    try {
        const latestProfile = await getCurrentUserProfile();

        if (latestProfile) {
            profile = {
                ...profile,
                ...latestProfile
            };
        }

    } catch (error) {
        console.warn(
            "NETRA could not refresh story author profile:",
            error
        );
    }

    const authorPhoto =
        profile.profileImage ||
        profile.photoURL ||
        profile.photoUrl ||
        profile.avatar ||
        user.photoURL ||
        "";

    const authorName =
        profile.name ||
        profile.displayName ||
        user.displayName ||
        user.email?.split("@")[0] ||
        "Netra Member";

    const mediaUrl = file
        ? await uploadMedia(file, "stories")
        : null;

    const now = Date.now();

    const storyData = {
        uid: user.uid,
        authorUid: user.uid,

        author: authorName,

        // Consistent profile-photo fields.
        authorPhoto,
        authorProfileImage: authorPhoto,
        profileImage: authorPhoto,

        text: cleanStoryText,
        mediaUrl,

        mediaType: file
            ? (
                file.type.startsWith("video/")
                    ? "video"
                    : "image"
            )
            : "",

        likes: [],
        comments: [],
        reposts: 0,

        createdAt: serverTimestamp(),

        expiresAt: new Date(
            now + 24 * 60 * 60 * 1000
        )
    };

    const storyRef = await addDoc(
        collection(db, "stories"),
        storyData
    );

    storyProfileCache.set(
        user.uid,
        authorPhoto
    );

    return storyRef;
}


/*
   Listen to stories in real time.

   Stories with missing profile photos are hydrated
   from the author's public or private profile.
*/

function listenToStories(
    callback,
    onError = console.error
) {
    const storiesQuery = query(
        collection(db, "stories"),
        orderBy("createdAt", "desc")
    );

    return onSnapshot(
        storiesQuery,

        async snapshot => {
            try {
                const activeStories = snapshot.docs
                    .map(item => ({
                        id: item.id,
                        ...item.data()
                    }))
                    .filter(isStoryActive);

                const hydratedStories = await Promise.all(
                    activeStories.map(async story => {
                        const authorPhoto =
                            await getStoryAuthorPhoto(story);

                        const finalPhoto =
                            story.authorPhoto ||
                            story.authorProfileImage ||
                            story.profileImage ||
                            authorPhoto;

                        return {
                            ...story,

                            authorPhoto: finalPhoto,

                            authorProfileImage: finalPhoto
                        };
                    })
                );

                callback(hydratedStories);

            } catch (error) {
                console.error(
                    "NETRA story processing error:",
                    error
                );

                onError(error);
            }
        },

        error => {
            console.error(
                "NETRA story listener error:",
                error
            );

            onError(error);
        }
    );
}


/*
   Like or unlike a story.
*/

async function toggleStoryLike(storyId) {
    const user = requireUser();

    const storyRef = doc(
        db,
        "stories",
        storyId
    );

    const result = await runTransaction(
        db,
        async transaction => {
            const snapshot = await transaction.get(
                storyRef
            );

            if (!snapshot.exists()) {
                throw new Error(
                    "Status no longer exists."
                );
            }

            const story = snapshot.data();

            if (!isStoryActive(story)) {
                throw new Error(
                    "This status has expired."
                );
            }

            const likes = story.likes || [];

            const liked = !likes.includes(user.uid);

            transaction.update(storyRef, {
                likes: liked
                    ? arrayUnion(user.uid)
                    : arrayRemove(user.uid)
            });

            return {
                liked,
                ownerId: story.uid || story.authorUid
            };
        }
    );

    if (result.liked) {
        await safelyCreateNotification({
            recipientId: result.ownerId,
            type: "likes",

            title: `${getUserName(user)} liked your status`,

            message: "Someone liked your NETRA status.",

            targetPage: "HomePage.html",
            targetId: storyId
        });
    }

    return result;
}


/*
   Add a comment to a story.
*/

async function addStoryComment(storyId, text) {
    const user = requireUser();

    const cleanComment = cleanText(
        text,
        2000
    );

    if (!cleanComment) {
        throw new Error("Write a comment first.");
    }

    const storyRef = doc(
        db,
        "stories",
        storyId
    );

    const storySnapshot = await getDoc(storyRef);

    if (!storySnapshot.exists()) {
        throw new Error(
            "Status no longer exists."
        );
    }

    const story = storySnapshot.data();

    if (!isStoryActive(story)) {
        throw new Error(
            "This status has expired."
        );
    }

    await updateDoc(storyRef, {
        comments: arrayUnion({
            uid: user.uid,
            author: getUserName(user),
            authorPhoto: getProfileImage(user),
            text: cleanComment,
            createdAt: new Date().toISOString()
        })
    });

    await safelyCreateNotification({
        recipientId: story.uid || story.authorUid,
        type: "comments",

        title: `${getUserName(user)} commented on your status`,

        message: cleanComment,

        targetPage: "HomePage.html",
        targetId: storyId
    });

    return true;
}


/*
   Repost a story.

   The new story belongs to the person reposting it,
   so their own profile photo is saved as its avatar.
*/

async function repostStory(storyId) {
    const user = requireUser();

    let profile = getSavedProfile(user);

    try {
        const latestProfile = await getCurrentUserProfile();

        if (latestProfile) {
            profile = {
                ...profile,
                ...latestProfile
            };
        }

    } catch (error) {
        console.warn(
            "NETRA could not refresh repost profile:",
            error
        );
    }

    const authorPhoto =
        profile.profileImage ||
        profile.photoURL ||
        profile.photoUrl ||
        profile.avatar ||
        user.photoURL ||
        "";

    const authorName =
        profile.name ||
        profile.displayName ||
        user.displayName ||
        user.email?.split("@")[0] ||
        "Netra Member";

    const originalRef = doc(
        db,
        "stories",
        storyId
    );

    const result = await runTransaction(
        db,
        async transaction => {
            const snapshot = await transaction.get(
                originalRef
            );

            if (!snapshot.exists()) {
                throw new Error(
                    "Status no longer exists."
                );
            }

            const original = snapshot.data();

            if (!isStoryActive(original)) {
                throw new Error(
                    "This status has expired."
                );
            }

            const newStoryRef = doc(
                collection(db, "stories")
            );

            transaction.update(originalRef, {
                reposts: increment(1)
            });

            transaction.set(newStoryRef, {
                uid: user.uid,
                authorUid: user.uid,

                author: authorName,

                authorPhoto,
                authorProfileImage: authorPhoto,
                profileImage: authorPhoto,

                text: original.text || "",
                mediaUrl: original.mediaUrl || null,
                mediaType: original.mediaType || "",

                likes: [],
                comments: [],
                reposts: 0,

                repostedFrom: storyId,

                createdAt: serverTimestamp(),

                expiresAt: new Date(
                    Date.now() + 24 * 60 * 60 * 1000
                )
            });

            return newStoryRef;
        }
    );

    storyProfileCache.set(
        user.uid,
        authorPhoto
    );

    return result;
}


/*
   Delete your own story.
*/

async function deleteOwnStory(storyId) {
    const user = requireUser();

    const storyRef = doc(
        db,
        "stories",
        storyId
    );

    const snapshot = await getDoc(storyRef);

    if (!snapshot.exists()) {
        throw new Error("Status not found.");
    }

    const story = snapshot.data();

    if (
        story.uid !== user.uid &&
        story.authorUid !== user.uid
    ) {
        throw new Error(
            "You can only delete your own status."
        );
    }

    await deleteDoc(storyRef);

    return true;
}


/* =====================================================
   14. FRIENDS SYSTEM
===================================================== */

function getFriendsCurrentUser() {
    return requireUser();
}


function makeFriendPerson(
    profile,
    fallbackUid = ""
) {
    return {
        uid: profile?.uid || fallbackUid,

        name:
            profile?.name ||
            profile?.username ||
            "Netra Member",

        username: profile?.username || "",

        profileImage:
            profile?.profileImage ||
            profile?.photoURL ||
            profile?.photoUrl ||
            profile?.avatar ||
            ""
    };
}


async function netraSearchMembers(searchTerm = "") {
    const user = getFriendsCurrentUser();

    const search = cleanText(
        searchTerm,
        100
    ).toLowerCase();

    if (!search) return [];

    const snapshot = await getDocs(
        query(
            collection(db, "publicProfiles"),
            limit(100)
        )
    );

    return snapshot.docs
        .map(item => ({
            uid: item.id,
            ...item.data()
        }))
        .filter(profile => {
            if (profile.uid === user.uid) {
                return false;
            }

            const name = String(
                profile.name || ""
            ).toLowerCase();

            const username = String(
                profile.username || ""
            ).toLowerCase();

            return (
                name.includes(search) ||
                username.includes(search)
            );
        })
        .slice(0, 20);
}


async function netraGetPublicProfile(uid) {
    if (!uid) return null;

    const snapshot = await getDoc(
        doc(db, "publicProfiles", uid)
    );

    if (!snapshot.exists()) return null;

    return {
        uid: snapshot.id,
        ...snapshot.data()
    };
}


/*
   Check whether two members are friends.
*/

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


/*
   Send a friend request.
*/

async function netraSendFriendRequest(receiverId) {
    const user = getFriendsCurrentUser();

    if (!receiverId || receiverId === user.uid) {
        throw new Error(
            "You cannot send a friend request to yourself."
        );
    }

    const receiverProfile = await netraGetPublicProfile(
        receiverId
    );

    if (!receiverProfile) {
        throw new Error(
            "This NETRA member could not be found."
        );
    }

    if (
        await netraAreFriends(
            user.uid,
            receiverId
        )
    ) {
        throw new Error(
            "You are already friends with this member."
        );
    }

    const [
        sentSnapshot,
        receivedSnapshot
    ] = await Promise.all([
        getDocs(
            query(
                collection(db, "friendRequests"),
                where("senderId", "==", user.uid)
            )
        ),

        getDocs(
            query(
                collection(db, "friendRequests"),
                where("receiverId", "==", user.uid)
            )
        )
    ]);

    const alreadySent = sentSnapshot.docs.some(
        item =>
            item.data().receiverId === receiverId &&
            item.data().status === "pending"
    );

    if (alreadySent) {
        throw new Error(
            "You have already sent this member a request."
        );
    }

    const alreadyReceived = receivedSnapshot.docs.some(
        item =>
            item.data().senderId === receiverId &&
            item.data().status === "pending"
    );

    if (alreadyReceived) {
        throw new Error(
            "This member has already sent you a request. Check your Requests tab."
        );
    }

    const requestRef = await addDoc(
        collection(db, "friendRequests"),
        {
            senderId: user.uid,
            receiverId,
            status: "pending",
            createdAt: serverTimestamp()
        }
    );

    await safelyCreateNotification({
        recipientId: receiverId,
        type: "friendRequests",

        title: `${getUserName(user)} sent you a friend request`,

        message: "Would like to connect with you on NETRA.",

        targetPage: "Friendspage.html",
        targetId: requestRef.id,
        requestId: requestRef.id
    });

    return {
        id: requestRef.id,
        profile: receiverProfile
    };
}


/*
   Get friends, incoming requests and sent requests.
*/

async function netraGetFriendsData() {
    const user = getFriendsCurrentUser();

    const [
        incomingSnapshot,
        outgoingSnapshot,
        firstFriendships,
        secondFriendships
    ] = await Promise.all([
        getDocs(
            query(
                collection(db, "friendRequests"),
                where("receiverId", "==", user.uid)
            )
        ),

        getDocs(
            query(
                collection(db, "friendRequests"),
                where("senderId", "==", user.uid)
            )
        ),

        getDocs(
            query(
                collection(db, "friendships"),
                where("userA", "==", user.uid)
            )
        ),

        getDocs(
            query(
                collection(db, "friendships"),
                where("userB", "==", user.uid)
            )
        )
    ]);

    const incoming = incomingSnapshot.docs.filter(
        item => item.data().status === "pending"
    );

    const outgoing = outgoingSnapshot.docs.filter(
        item => item.data().status === "pending"
    );

    const friendshipMap = new Map();

    [
        ...firstFriendships.docs,
        ...secondFriendships.docs
    ].forEach(item => {
        friendshipMap.set(item.id, item);
    });

    const friendships = [
        ...friendshipMap.values()
    ];

    const friendIds = friendships.map(item => {
        const data = item.data();

        return data.userA === user.uid
            ? data.userB
            : data.userA;
    });

    const incomingIds = incoming.map(
        item => item.data().senderId
    );

    const outgoingIds = outgoing.map(
        item => item.data().receiverId
    );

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
        if (profile) {
            profileMap[profile.uid] = profile;
        }
    });

    return {
        friends: friendships.map(item => {
            const data = item.data();

            const friendUid = data.userA === user.uid
                ? data.userB
                : data.userA;

            return {
                id: item.id,

                person: makeFriendPerson(
                    profileMap[friendUid],
                    friendUid
                )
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
    return (
        await netraGetFriendsData()
    ).requests;
}


async function netraGetSentFriendRequests() {
    return (
        await netraGetFriendsData()
    ).sent;
}


async function netraGetFriends() {
    return (
        await netraGetFriendsData()
    ).friends;
}


/*
   Get friend suggestions.
*/

async function netraGetFriendSuggestions() {
    const user = getFriendsCurrentUser();

    const data = await netraGetFriendsData();

    const excluded = new Set([
        user.uid,

        ...data.friends.map(
            item => item.person.uid
        ),

        ...data.requests.map(
            item => item.person.uid
        ),

        ...data.sent.map(
            item => item.person.uid
        )
    ]);

    const snapshot = await getDocs(
        query(
            collection(db, "publicProfiles"),
            limit(100)
        )
    );

    return snapshot.docs
        .map(item => ({
            uid: item.id,
            ...item.data()
        }))
        .filter(profile => !excluded.has(profile.uid))
        .slice(0, 20);
}


/*
   Accept a friend request and notify the sender.
*/

async function netraAcceptFriendRequest(requestId) {
    const user = getFriendsCurrentUser();

    const requestRef = doc(
        db,
        "friendRequests",
        requestId
    );

    const acceptedRequest = await runTransaction(
        db,
        async transaction => {
            const snapshot = await transaction.get(
                requestRef
            );

            if (!snapshot.exists()) {
                throw new Error(
                    "Friend request not found."
                );
            }

            const request = snapshot.data();

            if (
                request.receiverId !== user.uid ||
                request.status !== "pending"
            ) {
                throw new Error(
                    "You cannot accept this request."
                );
            }

            const sortedUsers = [
                user.uid,
                request.senderId
            ].sort();

            const friendshipId = sortedUsers.join("_");

            const friendshipRef = doc(
                db,
                "friendships",
                friendshipId
            );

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

            return {
                senderId: request.senderId
            };
        }
    );

    await safelyCreateNotification({
        recipientId: acceptedRequest.senderId,
        type: "friendAccepted",

        title: `${getUserName(user)} accepted your friend request`,

        message: "You are now connected on NETRA.",

        targetPage: "Friendspage.html",
        targetId: user.uid
    });

    return true;
}


/*
   Decline a friend request.
*/

async function netraDeclineFriendRequest(requestId) {
    const user = getFriendsCurrentUser();

    const requestRef = doc(
        db,
        "friendRequests",
        requestId
    );

    const snapshot = await getDoc(requestRef);

    if (!snapshot.exists()) {
        throw new Error(
            "This request no longer exists."
        );
    }

    const data = snapshot.data();

    if (
        data.receiverId !== user.uid ||
        data.status !== "pending"
    ) {
        throw new Error(
            "You cannot decline this request."
        );
    }

    await updateDoc(requestRef, {
        status: "declined",
        updatedAt: serverTimestamp()
    });

    return true;
}


/*
   Cancel a sent friend request.
*/

async function netraCancelFriendRequest(requestId) {
    const user = getFriendsCurrentUser();

    const requestRef = doc(
        db,
        "friendRequests",
        requestId
    );

    const snapshot = await getDoc(requestRef);

    if (!snapshot.exists()) {
        throw new Error(
            "This request no longer exists."
        );
    }

    if (snapshot.data().senderId !== user.uid) {
        throw new Error(
            "You cannot cancel this request."
        );
    }

    await deleteDoc(requestRef);

    return true;
}


/*
   Remove an existing friendship.
*/

async function netraRemoveFriend(friendshipId) {
    const user = getFriendsCurrentUser();

    const friendshipRef = doc(
        db,
        "friendships",
        friendshipId
    );

    const snapshot = await getDoc(friendshipRef);

    if (!snapshot.exists()) {
        throw new Error(
            "This friendship no longer exists."
        );
    }

    const data = snapshot.data();

    if (
        data.userA !== user.uid &&
        data.userB !== user.uid
    ) {
        throw new Error(
            "You cannot remove this friendship."
        );
    }

    await deleteDoc(friendshipRef);

    return true;
}


/* =====================================================
   15. CENTRAL NETRA API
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

    // Notifications API
    notifications: {
        create: createNotification,
        listen: listenToNotifications,
        markRead: markNotificationRead,
        markAllRead: markAllNotificationsRead,
        delete: deleteNotification,
        getUnreadCount: getUnreadNotificationCount,
        listenUnreadCount: listenToUnreadNotificationCount
    },

    // Direct notification functions
    createNotification,
    listenToNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    getUnreadNotificationCount,
    listenToUnreadNotificationCount,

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
    getStoryAuthorPhoto,
    getStoryAuthorProfile,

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
   16. AUTHENTICATION INITIALIZATION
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
            const profile = await getUserData(
                firebaseUser.uid
            );

            let currentProfile;

            if (profile) {
                currentProfile = {
                    ...getSavedProfile(firebaseUser),
                    ...profile,
                    uid: firebaseUser.uid
                };

            } else {
                currentProfile = getSavedProfile(
                    firebaseUser
                );

                if (!currentProfile.name) {
                    currentProfile.name =
                        firebaseUser.displayName ||
                        firebaseUser.email?.split("@")[0] ||
                        "Netra Member";
                }

                currentProfile.uid = firebaseUser.uid;
            }

            cacheUserProfile(
                firebaseUser.uid,
                currentProfile
            );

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

            authReadyResolve(
                firebaseUser || null
            );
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
   17. THEME INITIALIZATION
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

window.addEventListener(
    "focus",
    applySavedTheme
);

window.addEventListener(
    "pageshow",
    applySavedTheme
);


/* =====================================================
   18. NETRA READY EVENT
===================================================== */

window.dispatchEvent(
    new CustomEvent("netraReady", {
        detail: {
            Netra: window.Netra
        }
    })
);

console.info(
    "NETRA Central JavaScript loaded successfully."
);
