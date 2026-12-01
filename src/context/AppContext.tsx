import { onAuthStateChanged } from 'firebase/auth';
import {
  createContext,
  Dispatch,
  ReactNode,
  SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { PaymentRecord, toDateKey } from '../data/initialSchedule';
import { auth, isFirebaseConfigured } from '../firebase/config';
import {
  logoutFromFirebase,
  resolveSessionFromFirebaseUser,
  updateMemberAssignedTrainerInFirestore,
} from '../services/authService';
import {
  cancelBookingInFirestore,
  DEFAULT_TRAINER_CODE,
  joinWorkspaceAsMember,
  requestBookingInFirestore,
  saveWorkspaceMembersBoard,
  saveWorkspaceOperatingSettings,
  saveWorkspacePaymentsBoard,
  saveWorkspaceScheduleBoard,
  subscribeToWorkspace,
} from '../services/workspaceService';
import {
  AssignedTrainerInfo,
  ScreenRoute,
  SessionInfo,
  ThemeMode,
  UserRole,
} from '../types/app';
import { MemberProfile } from '../types/member';
import { ApprovalRequest, ScheduleMap } from '../types/schedule';
import {
  DEFAULT_OPERATING_SETTINGS,
  TrainerOperatingSettings,
} from '../types/settings';

interface WorkspaceTrainerMeta {
  trainerCode: string;
  trainerName: string;
  centerName: string;
}

interface AppContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  route: ScreenRoute;
  setRoute: (route: ScreenRoute) => void;
  session: SessionInfo | null;
  isAuthInitializing: boolean;
  loginNotice: string | null;
  setLoginNotice: (notice: string | null) => void;
  todayKey: string;
  members: MemberProfile[];
  operatingSettings: TrainerOperatingSettings;
  scheduleMap: ScheduleMap;
  setScheduleMap: Dispatch<SetStateAction<ScheduleMap>>;
  approvalRequests: ApprovalRequest[];
  setApprovalRequests: Dispatch<SetStateAction<ApprovalRequest[]>>;
  payments: PaymentRecord[];
  setPayments: Dispatch<SetStateAction<PaymentRecord[]>>;
  activeMember: MemberProfile;
  activeMemberTrainer: AssignedTrainerInfo;
  defaultWorkspaceTrainer: AssignedTrainerInfo;
  workspaceTrainerMeta: WorkspaceTrainerMeta | null;
  handleUpdateMember: (
    memberId: string,
    updater: (prev: MemberProfile) => MemberProfile,
  ) => void;
  handleSaveOperatingSettings: (nextSettings: TrainerOperatingSettings) => void;
  handleRequestBooking: (
    dateKey: string,
    time: string,
    member: MemberProfile,
  ) => void;
  handleCancelBooking: (
    dateKey: string,
    time: string,
    member: MemberProfile,
  ) => void;
  handleChangeTrainer: (nextTrainer: AssignedTrainerInfo) => void;
  handleLogout: () => void;
  completeLogin: (nextSession: SessionInfo) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [route, setRoute] = useState<ScreenRoute>('login');
  const routeRef = useRef<ScreenRoute>(route);
  routeRef.current = route;

  const [session, setSession] = useState<SessionInfo | null>(null);
  const [isAuthInitializing, setIsAuthInitializing] = useState<boolean>(
    Boolean(isFirebaseConfigured && auth),
  );
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  const todayKey = useMemo(() => toDateKey(new Date()), []);

  const [members, setMembersState] = useState<MemberProfile[]>([]);
  const [operatingSettings, setOperatingSettingsState] =
    useState<TrainerOperatingSettings>(DEFAULT_OPERATING_SETTINGS);
  const [scheduleMap, setScheduleMapState] = useState<ScheduleMap>({});
  const [approvalRequests, setApprovalRequestsState] = useState<ApprovalRequest[]>([]);
  const [payments, setPaymentsState] = useState<PaymentRecord[]>([]);
  const [memberAssignedTrainer, setMemberAssignedTrainer] =
    useState<AssignedTrainerInfo | null>(null);
  const [workspaceTrainerMeta, setWorkspaceTrainerMeta] =
    useState<WorkspaceTrainerMeta | null>(null);

  const membersRef = useRef<MemberProfile[]>(members);
  const scheduleMapRef = useRef<ScheduleMap>(scheduleMap);
  const approvalRequestsRef = useRef<ApprovalRequest[]>(approvalRequests);
  const paymentsRef = useRef<PaymentRecord[]>(payments);

  const scheduleFlushQueuedRef = useRef(false);
  const membersFlushQueuedRef = useRef(false);
  const paymentsFlushQueuedRef = useRef(false);

  const activeWorkspaceCode = useMemo(() => {
    if (session?.mode !== 'authenticated') return null;
    if (session.role === 'trainer') {
      return session.trainerCode || DEFAULT_TRAINER_CODE;
    }
    return (
      memberAssignedTrainer?.code ||
      session.assignedTrainerCode ||
      DEFAULT_TRAINER_CODE
    );
  }, [session, memberAssignedTrainer]);

  const activeWorkspaceCodeRef = useRef<string | null>(activeWorkspaceCode);
  activeWorkspaceCodeRef.current = activeWorkspaceCode;
  const isAuthenticatedRef = useRef<boolean>(false);
  isAuthenticatedRef.current = session?.mode === 'authenticated';

  const resetLocalWorkspaceToDefaults = useCallback(() => {
    membersRef.current = [];
    setMembersState([]);
    setOperatingSettingsState(DEFAULT_OPERATING_SETTINGS);
    scheduleMapRef.current = {};
    setScheduleMapState({});
    approvalRequestsRef.current = [];
    setApprovalRequestsState([]);
    paymentsRef.current = [];
    setPaymentsState([]);
    setMemberAssignedTrainer(null);
    setWorkspaceTrainerMeta(null);
  }, []);

  useEffect(() => {
    if (session?.mode !== 'authenticated' || !activeWorkspaceCode) {
      return;
    }

    const unsubscribe = subscribeToWorkspace(activeWorkspaceCode, {
      includePayments: session.role === 'trainer',
      onWorkspaceMeta: (meta) => {
        setWorkspaceTrainerMeta({
          trainerCode: meta.trainerCode,
          trainerName: meta.trainerName,
          centerName: meta.centerName,
        });
        setOperatingSettingsState(meta.operatingSettings);
      },
      onScheduleBoard: ({
        scheduleMap: remoteMap,
        approvalRequests: remoteReqs,
      }) => {
        scheduleMapRef.current = remoteMap;
        setScheduleMapState(remoteMap);
        approvalRequestsRef.current = remoteReqs;
        setApprovalRequestsState(remoteReqs);
      },
      onMembersBoard: (remoteMembers) => {
        membersRef.current = remoteMembers;
        setMembersState(remoteMembers);
      },
      onPaymentsBoard: (remotePayments) => {
        paymentsRef.current = remotePayments;
        setPaymentsState(remotePayments);
      },
    });

    return () => unsubscribe();
  }, [session?.mode, session?.role, activeWorkspaceCode]);

  const queueScheduleFlush = useCallback(() => {
    if (!isAuthenticatedRef.current || !activeWorkspaceCodeRef.current) return;
    if (scheduleFlushQueuedRef.current) return;
    scheduleFlushQueuedRef.current = true;
    const codeSnapshot = activeWorkspaceCodeRef.current;
    queueMicrotask(() => {
      scheduleFlushQueuedRef.current = false;
      if (
        !isAuthenticatedRef.current ||
        activeWorkspaceCodeRef.current !== codeSnapshot
      ) {
        return;
      }
      void saveWorkspaceScheduleBoard(
        codeSnapshot,
        scheduleMapRef.current,
        approvalRequestsRef.current,
      );
    });
  }, []);

  const queueMembersFlush = useCallback(() => {
    if (!isAuthenticatedRef.current || !activeWorkspaceCodeRef.current) return;
    if (membersFlushQueuedRef.current) return;
    membersFlushQueuedRef.current = true;
    const codeSnapshot = activeWorkspaceCodeRef.current;
    queueMicrotask(() => {
      membersFlushQueuedRef.current = false;
      if (
        !isAuthenticatedRef.current ||
        activeWorkspaceCodeRef.current !== codeSnapshot
      ) {
        return;
      }
      void saveWorkspaceMembersBoard(codeSnapshot, membersRef.current);
    });
  }, []);

  const queuePaymentsFlush = useCallback(() => {
    if (!isAuthenticatedRef.current || !activeWorkspaceCodeRef.current) return;
    if (paymentsFlushQueuedRef.current) return;
    paymentsFlushQueuedRef.current = true;
    const codeSnapshot = activeWorkspaceCodeRef.current;
    queueMicrotask(() => {
      paymentsFlushQueuedRef.current = false;
      if (
        !isAuthenticatedRef.current ||
        activeWorkspaceCodeRef.current !== codeSnapshot
      ) {
        return;
      }
      void saveWorkspacePaymentsBoard(codeSnapshot, paymentsRef.current);
    });
  }, []);

  const setScheduleMap = useCallback(
    (updater: SetStateAction<ScheduleMap>) => {
      const next =
        typeof updater === 'function' ? updater(scheduleMapRef.current) : updater;
      scheduleMapRef.current = next;
      setScheduleMapState(next);
      queueScheduleFlush();
    },
    [queueScheduleFlush],
  );

  const setApprovalRequests = useCallback(
    (updater: SetStateAction<ApprovalRequest[]>) => {
      const next =
        typeof updater === 'function'
          ? updater(approvalRequestsRef.current)
          : updater;
      approvalRequestsRef.current = next;
      setApprovalRequestsState(next);
      queueScheduleFlush();
    },
    [queueScheduleFlush],
  );

  const setPayments = useCallback(
    (updater: SetStateAction<PaymentRecord[]>) => {
      const next =
        typeof updater === 'function' ? updater(paymentsRef.current) : updater;
      paymentsRef.current = next;
      setPaymentsState(next);
      queuePaymentsFlush();
    },
    [queuePaymentsFlush],
  );

  const handleUpdateMember = useCallback(
    (memberId: string, updater: (prev: MemberProfile) => MemberProfile) => {
      const next = membersRef.current.map((member) =>
        member.id === memberId ? updater(member) : member,
      );
      membersRef.current = next;
      setMembersState(next);
      queueMembersFlush();
    },
    [queueMembersFlush],
  );

  const handleSaveOperatingSettings = useCallback(
    (nextSettings: TrainerOperatingSettings) => {
      setOperatingSettingsState(nextSettings);
      if (session?.mode === 'authenticated' && activeWorkspaceCode) {
        void saveWorkspaceOperatingSettings(
          activeWorkspaceCode,
          nextSettings,
          session.role === 'trainer' ? session.name : undefined,
        );
      }
    },
    [session?.mode, session?.role, session?.name, activeWorkspaceCode],
  );

  const handleRequestBooking = (
    dateKey: string,
    time: string,
    member: MemberProfile,
  ) => {
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const usedSessions = Math.max(0, member.totalSessions - member.remainingSessions);

    const newRequest: ApprovalRequest = {
      id: requestId,
      dateKey,
      time,
      memberName: member.name,
      completedCount: usedSessions,
      totalCount: member.totalSessions,
    };

    const nextDay = { ...(scheduleMapRef.current[dateKey] ?? {}) };
    nextDay[time] = {
      id: `slot-${requestId}`,
      dateKey,
      time,
      status: 'pending',
      memberName: member.name,
      completedCount: usedSessions,
      totalCount: member.totalSessions,
      requestId,
    };
    const nextScheduleMap = {
      ...scheduleMapRef.current,
      [dateKey]: nextDay,
    };
    const nextRequests = [newRequest, ...approvalRequestsRef.current];

    scheduleMapRef.current = nextScheduleMap;
    setScheduleMapState(nextScheduleMap);
    approvalRequestsRef.current = nextRequests;
    setApprovalRequestsState(nextRequests);

    if (session?.mode === 'authenticated' && activeWorkspaceCode) {
      void requestBookingInFirestore({
        workspaceCode: activeWorkspaceCode,
        dateKey,
        time,
        member,
      });
    }
  };

  const handleCancelBooking = (
    dateKey: string,
    time: string,
    member: MemberProfile,
  ) => {
    const existingSlot = scheduleMapRef.current[dateKey]?.[time];
    if (!existingSlot) return;

    const nextDay = { ...(scheduleMapRef.current[dateKey] ?? {}) };
    delete nextDay[time];
    const nextScheduleMap = {
      ...scheduleMapRef.current,
      [dateKey]: nextDay,
    };
    const nextRequests = approvalRequestsRef.current.filter(
      (req) =>
        req.id !== existingSlot.requestId &&
        !(req.dateKey === dateKey && req.time === time),
    );

    scheduleMapRef.current = nextScheduleMap;
    setScheduleMapState(nextScheduleMap);
    approvalRequestsRef.current = nextRequests;
    setApprovalRequestsState(nextRequests);

    if (existingSlot.status === 'confirmed' && !existingSlot.isSessionCompleted) {
      const nextMembers = membersRef.current.map((m) =>
        m.id === member.id
          ? {
              ...m,
              remainingSessions: Math.min(
                m.totalSessions,
                m.remainingSessions + 1,
              ),
            }
          : m,
      );
      membersRef.current = nextMembers;
      setMembersState(nextMembers);
    }

    if (session?.mode === 'authenticated' && activeWorkspaceCode) {
      void cancelBookingInFirestore({
        workspaceCode: activeWorkspaceCode,
        dateKey,
        time,
        memberId: member.id,
      });
    }
  };

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setIsAuthInitializing(false);
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (!firebaseUser) {
        setSession(null);
        resetLocalWorkspaceToDefaults();
        if (!routeRef.current.startsWith('signup-')) {
          setRoute('login');
        }
        setIsAuthInitializing(false);
        return;
      }
      if (routeRef.current.startsWith('signup-')) {
        setIsAuthInitializing(false);
        return;
      }

      void resolveSessionFromFirebaseUser(firebaseUser)
        .then((resolved) => {
          if (routeRef.current.startsWith('signup-')) return;
          setSession(resolved);
          setRoute('dashboard');
        })
        .catch(() => {
          setSession(null);
          setRoute('login');
        })
        .finally(() => {
          setIsAuthInitializing(false);
        });
    });
    return () => unsubscribe();
  }, [resetLocalWorkspaceToDefaults]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const activeMember = useMemo(() => {
    if (session?.mode === 'authenticated' && session.role === 'member') {
      const byUid = session.uid
        ? members.find((m) => m.uid === session.uid)
        : undefined;
      if (byUid) return byUid;

      const byEmail = session.email
        ? members.find(
            (m) => m.email.toLowerCase() === session.email?.toLowerCase(),
          )
        : undefined;
      if (byEmail) return byEmail;

      const byName = session.name
        ? members.find((m) => m.name === session.name)
        : undefined;
      if (byName) return byName;

      return {
        id: `mem-${session.uid?.slice(0, 12) || 'user'}`,
        uid: session.uid,
        name: session.name || '회원',
        email: session.email || '',
        birthdate: session.birthdate || '',
        phone: session.phone || '',
        gender: session.gender === 'female' ? ('여성' as const) : ('남성' as const),
        remainingSessions: 0,
        totalSessions: 0,
        inBodyHistory: [],
        trainerMemo: '',
      };
    }

    return (
      members[0] ?? {
        id: 'mem-empty',
        name: session?.name || '회원',
        email: session?.email || '',
        birthdate: '',
        phone: '',
        gender: '남성' as const,
        remainingSessions: 0,
        totalSessions: 0,
        inBodyHistory: [],
        trainerMemo: '',
      }
    );
  }, [members, session]);

  const defaultTrainerCode =
    session?.mode === 'authenticated'
      ? session.role === 'trainer'
        ? session.trainerCode || DEFAULT_TRAINER_CODE
        : session.assignedTrainerCode || DEFAULT_TRAINER_CODE
      : DEFAULT_TRAINER_CODE;

  const defaultTrainerName =
    workspaceTrainerMeta?.trainerName ||
    (session?.mode === 'authenticated' && session.role === 'trainer' && session.name
      ? session.name
      : session?.mode === 'authenticated' &&
          session.role === 'member' &&
          session.assignedTrainerName
        ? session.assignedTrainerName
        : '담당 트레이너');

  const defaultTrainerEmail =
    session?.mode === 'authenticated' && session.role === 'trainer' && session.email
      ? session.email
      : '';

  const defaultWorkspaceTrainer: AssignedTrainerInfo = {
    name: defaultTrainerName,
    centerName: workspaceTrainerMeta?.centerName || operatingSettings.centerName,
    email: defaultTrainerEmail,
    code: defaultTrainerCode,
  };

  const activeMemberTrainer: AssignedTrainerInfo = memberAssignedTrainer
    ? {
        ...memberAssignedTrainer,
        name:
          workspaceTrainerMeta?.trainerCode === memberAssignedTrainer.code
            ? workspaceTrainerMeta.trainerName
            : memberAssignedTrainer.name,
        centerName:
          workspaceTrainerMeta?.trainerCode === memberAssignedTrainer.code
            ? workspaceTrainerMeta.centerName
            : memberAssignedTrainer.centerName,
      }
    : defaultWorkspaceTrainer;

  const handleChangeTrainer = (nextTrainer: AssignedTrainerInfo) => {
    const isBackToDefault = nextTrainer.code === defaultWorkspaceTrainer.code;
    setMemberAssignedTrainer(isBackToDefault ? null : nextTrainer);

    if (session?.mode === 'authenticated' && session.uid) {
      if (session.role === 'member') {
        setSession((prev) =>
          prev
            ? {
                ...prev,
                assignedTrainerCode: nextTrainer.code,
                assignedTrainerName: nextTrainer.name,
                centerName: nextTrainer.centerName,
              }
            : prev,
        );
        void updateMemberAssignedTrainerInFirestore(session.uid, nextTrainer, {
          name: session.name || activeMember.name,
          email: session.email || activeMember.email,
          phone: session.phone || activeMember.phone,
          birthdate: session.birthdate || activeMember.birthdate,
          gender: session.gender,
        });
      } else {
        void joinWorkspaceAsMember({
          workspaceCode: nextTrainer.code,
          memberUid: session.uid,
          memberName: activeMember.name,
          memberEmail: activeMember.email,
          phone: activeMember.phone,
          birthdate: activeMember.birthdate,
          gender: activeMember.gender === '여성' ? 'female' : 'male',
          fallbackTrainerName: nextTrainer.name,
          fallbackCenterName: nextTrainer.centerName,
        });
      }
    }
  };

  const handleLogout = () => {
    void logoutFromFirebase();
    setSession(null);
    resetLocalWorkspaceToDefaults();
    setRoute('login');
  };

  const completeLogin = (nextSession: SessionInfo) => {
    setLoginNotice(null);
    setMemberAssignedTrainer(null);
    setSession(nextSession);
    setRoute('dashboard');
  };

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        route,
        setRoute,
        session,
        isAuthInitializing,
        loginNotice,
        setLoginNotice,
        todayKey,
        members,
        operatingSettings,
        scheduleMap,
        setScheduleMap,
        approvalRequests,
        setApprovalRequests,
        payments,
        setPayments,
        activeMember,
        activeMemberTrainer,
        defaultWorkspaceTrainer,
        workspaceTrainerMeta,
        handleUpdateMember,
        handleSaveOperatingSettings,
        handleRequestBooking,
        handleCancelBooking,
        handleChangeTrainer,
        handleLogout,
        completeLogin,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used inside AppProvider');
  }
  return ctx;
}
