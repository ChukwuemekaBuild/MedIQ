import React, { createContext, useContext, useEffect, useState } from "react";
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from "firebase/auth";
import { doc, enableNetwork, getDoc, setDoc } from "firebase/firestore";
import {
  auth,
  db,
  googleProvider,
  BOOTSTRAPPED_ADMIN_EMAIL,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from "../firebase";
import { UserProfile } from "../types";

interface FirebaseContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isModerator: boolean;
  connectionOk: boolean;
  signInWithGoogle: () => Promise<UserProfile | null>;
  signOutUser: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateUserProfileInDb: (updated: Partial<UserProfile>) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isModerator, setIsModerator] = useState(false);
  const [connectionOk, setConnectionOk] = useState(true);

  const loadOrCreateUserProfile = async (fbUser: User): Promise<UserProfile | null> => {
    const userPath = `users/${fbUser.uid}`;
    const isBootstrappedAdmin =
      Boolean(fbUser.emailVerified) &&
      fbUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    try {
      let adminFlag = isBootstrappedAdmin;
      let modFlag = isBootstrappedAdmin;
      if (!adminFlag && fbUser.emailVerified) {
        try {
          const adminDoc = await getDoc(doc(db, "admins", fbUser.uid));
          adminFlag = adminDoc.exists();
          if (adminFlag) modFlag = true;
        } catch {
          // Non-admin read denial expected for students
        }
      }
      if (!modFlag && fbUser.emailVerified) {
        try {
          const modDoc = await getDoc(doc(db, "moderators", fbUser.uid));
          modFlag = modDoc.exists();
        } catch {
          // Non-moderator expected
        }
      }
      setIsAdmin(adminFlag);
      setIsModerator(modFlag);
      setIsSuperAdmin(isBootstrappedAdmin);

      const userSnap = await getDoc(doc(db, "users", fbUser.uid));
      if (userSnap.exists()) {
        const data = userSnap.data() as Record<string, any>;
        const superAdminFlag = isBootstrappedAdmin || (adminFlag && data.role === "super_admin");
        setIsSuperAdmin(superAdminFlag);
        const resolvedRole = superAdminFlag
          ? "super_admin"
          : adminFlag
          ? "admin"
          : modFlag
          ? "moderator"
          : data.role || "student";
        const mapped: UserProfile = {
          id: fbUser.uid,
          fullName: data.fullName || fbUser.displayName || "MedIQ Learner",
          email: data.email || fbUser.email || "",
          role: resolvedRole,
          userType: superAdminFlag || adminFlag ? "Admin" : data.userType || "University Student",
          isRestricted: Boolean(data.isRestricted),
          bio: data.bio || "",
          coursesOfInterest: Array.isArray(data.coursesOfInterest) ? data.coursesOfInterest : [],
          blockedUserIds: Array.isArray(data.blockedUserIds) ? data.blockedUserIds : [],
          profilePrivacy: data.profilePrivacy || { showBio: true, showCourses: true, showStats: true },
          academicCategory: data.academicCategory || "University",
          institution: data.institution || "",
          faculty: data.faculty || "",
          department: data.department || "",
          levelOrYear: data.levelOrYear || "100 Level",
          semester: data.semester || "First Semester",
          matricNumber: data.matricNumber || "",
          preferredCourse: data.preferredCourse || "",
          targetJambScore: data.targetJambScore || 320,
          jambYear: data.jambYear || 2026,
          createdAt: data.createdAt || new Date().toISOString().split("T")[0],
          isEmailVerified: Boolean(fbUser.emailVerified),
          avatarUrl: fbUser.photoURL || undefined,
          learningStreakDays: data.learningStreakDays ?? 1,
          questionsAnswered: data.questionsAnswered ?? 0,
          quizAttemptsCount: data.quizAttemptsCount ?? 0,
          averageScorePercentage: data.averageScorePercentage ?? 0,
          strongestSubject: data.strongestSubject || "None yet",
          weakestSubject: data.weakestSubject || "None yet",
          showOnLeaderboard: data.showOnLeaderboard ?? true,
          dailyRemindersEnabled: data.dailyRemindersEnabled ?? false,
        };
        setProfile(mapped);
        return mapped;
      }

      const nowIso = new Date().toISOString();
      const newRole = isBootstrappedAdmin ? "super_admin" : adminFlag ? "admin" : "student";
      setIsSuperAdmin(isBootstrappedAdmin);
      const newProfilePayload = {
        uid: fbUser.uid,
        fullName: fbUser.displayName || "MedIQ Learner",
        email: fbUser.email || "",
        role: newRole,
        userType: adminFlag ? "Admin" : "University Student",
        academicCategory: "University",
        institution: "",
        faculty: "",
        department: "",
        levelOrYear: "100 Level",
        semester: "First Semester",
        learningStreakDays: 1,
        questionsAnswered: 0,
        quizAttemptsCount: 0,
        averageScorePercentage: 0,
        strongestSubject: "None yet",
        weakestSubject: "None yet",
        showOnLeaderboard: true,
        dailyRemindersEnabled: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await setDoc(doc(db, "users", fbUser.uid), newProfilePayload);
      await setDoc(doc(db, "publicProfiles", fbUser.uid), {
        uid: fbUser.uid,
        displayName: newProfilePayload.fullName,
        userType: newProfilePayload.userType,
        learningStreakDays: 1,
        totalChallengeScore: 0,
        badgesCount: 0,
        showOnLeaderboard: true,
        updatedAt: nowIso,
      });

      const created: UserProfile = {
        id: fbUser.uid,
        fullName: newProfilePayload.fullName,
        email: newProfilePayload.email,
        role: newRole,
        userType: adminFlag ? "Admin" : "University Student",
        academicCategory: "University",
        institution: "",
        faculty: "",
        department: "",
        levelOrYear: "100 Level",
        semester: "First Semester",
        createdAt: nowIso.split("T")[0],
        isEmailVerified: Boolean(fbUser.emailVerified),
        avatarUrl: fbUser.photoURL || undefined,
        learningStreakDays: 1,
        questionsAnswered: 0,
        quizAttemptsCount: 0,
        averageScorePercentage: 0,
        strongestSubject: "None yet",
        weakestSubject: "None yet",
        showOnLeaderboard: true,
        dailyRemindersEnabled: false,
      };
      setProfile(created);
      return created;
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      const isOfflineErr =
        msg.includes("client is offline") ||
        msg.includes("unavailable") ||
        msg.includes("could not reach cloud firestore");
      if (isOfflineErr) {
        setConnectionOk(false);
        const fallbackProfile: UserProfile = {
          id: fbUser.uid,
          fullName: fbUser.displayName || "MedIQ Learner",
          email: fbUser.email || "",
          role: isBootstrappedAdmin ? "super_admin" : "student",
          userType: isBootstrappedAdmin ? "Admin" : "University Student",
          academicCategory: "University",
          institution: "",
          faculty: "",
          department: "",
          levelOrYear: "100 Level",
          semester: "First Semester",
          createdAt: new Date().toISOString().split("T")[0],
          isEmailVerified: Boolean(fbUser.emailVerified),
          avatarUrl: fbUser.photoURL || undefined,
          learningStreakDays: 1,
          questionsAnswered: 0,
          quizAttemptsCount: 0,
          averageScorePercentage: 0,
          strongestSubject: "None yet",
          weakestSubject: "None yet",
          showOnLeaderboard: true,
          dailyRemindersEnabled: false,
        };
        setProfile((prev) => prev || fallbackProfile);
        return fallbackProfile;
      }
      try {
        handleFirestoreError(error, OperationType.GET, userPath);
      } catch {
        // Logged structured error; continue gracefully
      }
      return null;
    }
  };

  useEffect(() => {
    let cancelled = false;
    const retryConnection = () => {
      enableNetwork(db)
        .catch(() => {})
        .finally(() => {
          testFirestoreConnection().then((ok) => {
            if (cancelled) return;
            setConnectionOk(ok);
            if (ok && auth.currentUser) {
              loadOrCreateUserProfile(auth.currentUser);
            }
          });
        });
    };

    testFirestoreConnection().then((ok) => {
      if (!cancelled) setConnectionOk(ok);
    });

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        await loadOrCreateUserProfile(fbUser);
      } else {
        setProfile(null);
        setIsAdmin(false);
        setIsSuperAdmin(false);
        setIsModerator(false);
      }
      setAuthReady(true);
    });

    window.addEventListener("online", retryConnection);

    return () => {
      cancelled = true;
      window.removeEventListener("online", retryConnection);
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = async (): Promise<UserProfile | null> => {
    const result = await signInWithPopup(auth, googleProvider);
    if (result.user) {
      return await loadOrCreateUserProfile(result.user);
    }
    return null;
  };

  const signOutUser = async () => {
    await firebaseSignOut(auth);
    setProfile(null);
    setIsAdmin(false);
    setIsSuperAdmin(false);
    setIsModerator(false);
  };

  const refreshProfile = async () => {
    if (firebaseUser) {
      await loadOrCreateUserProfile(firebaseUser);
    }
  };

  const updateUserProfileInDb = async (updated: Partial<UserProfile>) => {
    if (!firebaseUser) return;
    const path = `users/${firebaseUser.uid}`;
    const nowIso = new Date().toISOString();
    const safeUpdates: Record<string, any> = { updatedAt: nowIso };
    const allowedKeys: (keyof UserProfile)[] = [
      "fullName",
      "userType",
      "bio",
      "coursesOfInterest",
      "blockedUserIds",
      "profilePrivacy",
      "academicCategory",
      "institution",
      "faculty",
      "department",
      "levelOrYear",
      "semester",
      "matricNumber",
      "preferredCourse",
      "targetJambScore",
      "jambYear",
      "learningStreakDays",
      "questionsAnswered",
      "quizAttemptsCount",
      "averageScorePercentage",
      "strongestSubject",
      "weakestSubject",
      "showOnLeaderboard",
      "dailyRemindersEnabled",
    ];

    for (const k of allowedKeys) {
      if (updated[k] !== undefined) {
        safeUpdates[k] = updated[k];
      }
    }

    const isBootstrappedAdmin =
      Boolean(firebaseUser.emailVerified) &&
      firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

    const mergePayload: Record<string, any> = {
      uid: firebaseUser.uid,
      fullName: updated.fullName || profile?.fullName || firebaseUser.displayName || "MedIQ Learner",
      email: profile?.email || firebaseUser.email || "",
      role: profile?.role || (isBootstrappedAdmin ? "admin" : "student"),
      userType: updated.userType || profile?.userType || (isBootstrappedAdmin ? "Admin" : "University Student"),
      createdAt: profile?.createdAt || nowIso,
      ...safeUpdates,
    };

    try {
      await setDoc(doc(db, "users", firebaseUser.uid), mergePayload, { merge: true });
      const shouldSyncPublic =
        updated.fullName !== undefined ||
        updated.userType !== undefined ||
        updated.showOnLeaderboard !== undefined ||
        updated.learningStreakDays !== undefined ||
        updated.bio !== undefined ||
        updated.coursesOfInterest !== undefined ||
        updated.profilePrivacy !== undefined;

      if (shouldSyncPublic) {
        const privacy = updated.profilePrivacy || profile?.profilePrivacy;
        await setDoc(
          doc(db, "publicProfiles", firebaseUser.uid),
          {
            uid: firebaseUser.uid,
            displayName: updated.fullName || profile?.fullName || firebaseUser.displayName || "MedIQ Learner",
            userType: updated.userType || profile?.userType || "Student",
            learningStreakDays: updated.learningStreakDays ?? profile?.learningStreakDays ?? 1,
            showOnLeaderboard: updated.showOnLeaderboard ?? profile?.showOnLeaderboard ?? true,
            bio: (updated.bio ?? profile?.bio ?? "").slice(0, 400),
            coursesOfInterest: (updated.coursesOfInterest ?? profile?.coursesOfInterest ?? []).slice(0, 30),
            showBio: privacy?.showBio ?? true,
            showCourses: privacy?.showCourses ?? true,
            showStats: privacy?.showStats ?? true,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }
      setProfile((prev) => (prev ? { ...prev, ...updated } : prev));
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
      if (msg.includes("client is offline") || msg.includes("unavailable") || msg.includes("could not reach cloud firestore")) {
        setConnectionOk(false);
        setProfile((prev) => (prev ? { ...prev, ...updated } : prev));
        throw new Error("You appear to be offline. Changes were applied for this session and will need a connection to sync.");
      }
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        isAdmin,
        isSuperAdmin,
        isModerator,
        connectionOk,
        signInWithGoogle,
        signOutUser,
        refreshProfile,
        updateUserProfileInDb,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export const useFirebase = () => {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error("useFirebase must be used within a FirebaseProvider");
  }
  return ctx;
};
