import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import { useToast, type ToastAction } from "../components/Toast";
import { useAnnouncer } from "../components/useAnnouncer";
import {
  addLost,
  addToShown,
  lostText,
  rolledText,
  type LostEdits,
} from "./lostEdits";
import { formatUpcoming } from "./time";
import { useTypingHold } from "./useTypingHold";
import type { EraseFilter, EraserMode } from "../page/erase";
import * as Y from "yjs";
import { PageView, type PointerTool } from "../page/PageView";
import { TextLayer } from "../page/TextLayer";
import { PhotoControls, PhotoImages, type PhotoDrag } from "../page/PhotoLayer";
import { PhotoPanel } from "../page/PhotoPanel";
import { photoBase } from "../page/photos";
import { usePhotoPicker } from "../page/usePhotoPicker";
import { createTextBoxAt, removeLeftoverEmptyBoxes } from "../page/textbox";
import { primeKeyboard, releaseKeyboard } from "../page/keyboardProxy";
import type { Point } from "../page/geometry";
import { isPageBlank, readTextBoxes, updateTextBox } from "../page/doc";
import { useBoxPeek, useReadableEditing } from "./useReadableEditing";
import { fontOf, newBoxFontSize } from "../page/fonts";
import { LayerPanel } from "../page/LayerPanel";
import { useLayerList } from "../page/useLayers";
import { loadHiddenLayers, saveHiddenLayers } from "./hiddenLayers";
import { Toolbar } from "../page/Toolbar";
import {
  INKS,
  eraserRadius,
  isKnownInk,
  pushRecentInk,
  strokeWidth,
  type Brush,
  type ToolKind,
  type WidthLevel,
} from "../page/tools";
import type { ShapeFill, ShapeKind } from "../page/shapes";
import { hasSelection, useEditTools } from "../page/useEditTools";
import type { UndoStep } from "../page/undo";
import { keyTargetOf, useUndo } from "../page/useUndo";
import { useNavigate } from "react-router";
import { kakaoLoginHref } from "../components/Brand";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  ARRIVE_AT_TITLE,
  noteDeletedNotice,
  noteLeftNotice,
  useFocusOnArrival,
} from "../components/useFocusOnArrival";
import { ErrorScreen, MessageCard } from "../pages/ErrorScreen";
import { BottomArea } from "./BottomArea";
import { ConnectionPill } from "./ConnectionPill";
import { LongPressName } from "../components/LongPressName";
import { NewsButton } from "../news/NewsButton";
import { PaperButton } from "./PaperButton";
import {
  isCustomPaperColor,
  paperImageBase,
  type PaperChange,
} from "../page/paper";
import { usePaperSync } from "./usePaperSync";
import { usePaperImage } from "./usePaperImage";
import { fingerScrollsOnly, type PenOnlyMode } from "../page/penOnly";
import { SuggestButton, type SuggestionContext } from "../suggest/SuggestButton";
import { NoteHeader } from "./NoteHeader";
import { Cursors } from "./Cursors";
import { MemberLimitControl } from "./MemberLimitControl";
import { SealHourControl } from "./SealHourControl";
import { loadToolPrefs, saveToolPrefs } from "./toolPrefs";
import {
  loadToolbarDock,
  saveToolbarDock,
  type ToolbarDock,
} from "../page/toolbarDock";
import { stepZoom, ZoomControl, type Zoom } from "./ZoomControl";
import { ViewControl } from "./ViewControl";
import { useIsPhone } from "../components/useIsPhone";
import { DeleteSelectedButton } from "./DeleteSelectedButton";
import { RotateControl } from "./RotateControl";
import { VIEW_IDENTITY, mirrorView, rotateView, type ViewTransform } from "../page/viewTransform";
import {
  comboOf,
  fetchKeymap,
  keyRoute,
  useKeymap,
  keyHint,
} from "../page/shortcuts";
import { ShortcutsButton } from "./ShortcutsButton";
import { uniquePeople, usePresence } from "./usePresence";
import { usePeerNotices } from "./usePeerNotices";
import { useNewVersion } from "./useNewVersion";
import { refreshStop } from "./refreshStop";
import { useRealtime, type FatalReason, type NoteInfo } from "./useRealtime";
import {
  UNSENT_TITLE,
  UNSENT_RISK,
  UNSENT_WARNING,
  SAVED_TITLE,
  useInAppLeaveGuard,
  useLeaveWarning,
  useUnsentChanges,
  SAVED_AFTER_DROP,
  useSavedAfterDrop,
} from "./unsent";
import {
  leftUnsentText,
  rememberLeftUnsent,
  takeLeftUnsent,
} from "./leftUnsent";
import { useOnline } from "../useOnline";
import { useRolledNotice, type LeftPage } from "./useRolledNotice";
import type { NoteDetail } from "./types";
import "./note.css";

type Props = { initial: NoteDetail };

const TOOL_SWITCHED = "선택·이동 도구로 바꿨어요";

export function NotePage({ initial }: Props) {
  const [note, setNote] = useState(initial);
  const [clockOffset] = useState(
    () => new Date(initial.serverNow).getTime() - Date.now(),
  );
  const [fatal, setFatal] = useState<FatalReason | null>(null);
  // 운영 조치로 끊겼을 때 서버가 알려 주는 사유(닫힌 까닭·정지 기간)
  const [blockedDetail, setBlockedDetail] = useState<string | null>(null);
  useEffect(() => {
    if (fatal !== "closed" && fatal !== "suspended" && fatal !== "kicked")
      return;
    // 사유만 읽는다: 참여는 하지 않는다(join=false). 나간 사람이 따라 들어와 다시 참여자가 되면 안 된다(#412)
    api(`/api/notes/${note.id}?join=false`).catch((e) => {
      // code가 없는 403은 서버가 까닭을 주지 않은 것이라 화면의 설명을 그대로 둔다
      if (e instanceof ApiError && e.status === 403 && e.code)
        setBlockedDetail(e.message);
    });
  }, [fatal, note.id]);
  const { toast, show, kept, drop } = useToast();
  // 작은 화면(아래 도구가 한 알약에 모인다, #395)
  const phone = useIsPhone();
  const navigate = useNavigate();
  // 사람이 누르는 앱 안 이동. 떠나기 가드가 만들어진 뒤에 그 `go` 로 바뀐다(#460)
  const goRef = useRef<(to: string) => void>((to) => void navigate(to));
  const titleRef = useRef<HTMLHeadingElement>(null);
  useFocusOnArrival(titleRef);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 도구 상태. 마지막으로 고른 값을 이 브라우저에 기억해 새로고침·재방문 때 되살린다.
  const [prefs] = useState(loadToolPrefs);
  const [dock, setDock] = useState<ToolbarDock>(loadToolbarDock);
  const moveToolbar = useCallback((next: ToolbarDock) => {
    setDock(next);
    saveToolbarDock(next);
  }, []);
  const [tool, setTool] = useState<ToolKind>(prefs.tool);
  // 사진을 올리는 동안 바꾼 도구도 보게 ref 로 읽는다
  const toolRef = useRef(tool);
  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);
  const [chosenInk, setChosenInk] = useState<string>(prefs.ink);
  // 최근 쓴 색(최신이 앞). 잉크를 고를 때마다 앞에 넣는다
  const [recentInks, setRecentInks] = useState<string[]>(prefs.recentInks);
  const setInk = useCallback((color: string) => {
    setChosenInk(color);
    setRecentInks((r) => pushRecentInk(r, color));
  }, []);
  // 스포이트: 켜면 다음 한 번의 지면 터치가 그 자리 색을 집는다
  const [picking, setPicking] = useState(false);
  // 새 번들이 나와 있는지(useNewVersion). 페이지 교체 때 옛 코드로 새 응답을 읽다 죽지 않게 새로고침한다(GlitchTip #102)
  const newVersionRef = useRef(false);
  const [widthLevel, setWidthLevel] = useState<WidthLevel>(prefs.widthLevel);
  const [customWidth, setCustomWidth] = useState<number | null>(
    prefs.customWidth,
  );
  // 기본 굵기를 고르면 직접 정한 굵기는 쓰지 않는다
  const chooseWidth = useCallback((level: WidthLevel) => {
    setWidthLevel(level);
    setCustomWidth(null);
  }, []);
  const [eraserLevel, setEraserLevel] = useState<WidthLevel>(
    prefs.eraserLevel,
  );
  const [eraserWidth, setEraserWidth] = useState<number | null>(
    prefs.eraserWidth,
  );
  const chooseEraserLevel = useCallback((level: WidthLevel) => {
    setEraserLevel(level);
    setEraserWidth(null);
  }, []);
  const eraserR = eraserRadius(eraserLevel, eraserWidth);
  // 지우개 방식(범위·획·올가미)과 지울 대상 거르기(브라우저에 기억)
  const [eraserMode, setEraserMode] = useState<EraserMode>(prefs.eraserMode);
  const [eraseFilter, setEraseFilter] = useState<EraseFilter>(
    prefs.eraseFilter,
  );
  // 「이 장 모두 지우기」 확인 창에 보일 획 수(null이면 창을 닫았다)
  const [confirmClear, setConfirmClear] = useState<number | null>(null);
  // 채색 붓 설정(브라우저에 기억)
  const [paintLevel, setPaintLevel] = useState<WidthLevel>(prefs.paintLevel);
  const [paintWidth, setPaintWidth] = useState<number | null>(
    prefs.paintWidth,
  );
  const choosePaintLevel = useCallback((level: WidthLevel) => {
    setPaintLevel(level);
    setPaintWidth(null);
  }, []);
  const [paintOpacity, setPaintOpacity] = useState(prefs.paintOpacity);
  const [paintSoft, setPaintSoft] = useState(prefs.paintSoft);
  const paintPx = strokeWidth("paint", paintLevel, paintWidth);
  const [font, setFont] = useState<string>(prefs.font);
  const [brush, setBrush] = useState<Brush>(prefs.brush);
  const [pressureOn, setPressureOn] = useState(prefs.pressure);
  const [penOnly, setPenOnly] = useState<PenOnlyMode>(prefs.penOnly);
  // 화면 고정: 손가락·휠로 화면이 움직이지 않게. 기기마다 쓰는 법이 달라 브라우저에 기억한다.
  const [viewLock, setViewLock] = useState(prefs.viewLock);
  // 선택·이동이 내가 그린 획만 고르게(남의 획을 잘못 옮기지 않게). 브라우저에 기억한다.
  const [selectMine, setSelectMine] = useState(prefs.selectMine);
  // 선택·이동이 빈 곳에서 끌 때 상자 대신 올가미로 두르기. 브라우저에 기억한다.
  const [selectLasso, setSelectLasso] = useState(prefs.selectLasso);
  // 더해 고르기(터치에서 shift 대신). 잠깐 켜 쓰는 것이라 도구 설정에 남기지 않는다.
  const [selectAdd, setSelectAdd] = useState(false);
  // 집중 모드: 머리글·아래 칩을 숨기고 툴바만 종이 위에 띄운다. 되는 기기에서는 브라우저 전체 화면까지.
  const [focus, setFocus] = useState(false);
  const toggleFocus = useCallback((on: boolean) => {
    setFocus(on);
    const root = document.documentElement;
    if (on) {
      if (!document.fullscreenElement)
        root.requestFullscreen?.().catch(() => {});
    } else if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);
  useEffect(() => {
    if (!focus) return;
    // 브라우저 전체 화면을 먼저 나가면(Esc 등) 집중 모드도 끈다. 전체 화면이 아니었다면 Esc로 끈다.
    const onFull = () => {
      if (!document.fullscreenElement) setFocus(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector('[role="dialog"]'))
        return;
      toggleFocus(false);
    };
    document.addEventListener("fullscreenchange", onFull);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFull);
      window.removeEventListener("keydown", onKey);
    };
  }, [focus, toggleFocus]);
  // 이번 방문에서 펜 입력을 본 적이 있는지. 자동 모드는 그때부터 손가락을 스크롤로만 쓰고 한 번 알린다.
  const [penSeen, setPenSeen] = useState(false);
  const onPenSeen = useCallback(() => {
    setPenSeen(true);
    if (penOnly === "auto")
      show(
        "펜이 감지돼 손가락은 화면만 옮겨요. 오른쪽 아래 손 버튼으로 바꿀 수 있어요.",
      );
  }, [penOnly, show]);
  const fingerMoves = fingerScrollsOnly(penOnly, penSeen);
  const chooseFingerMoves = useCallback(
    (on: boolean) => {
      setPenOnly(on ? "on" : "off");
      show(
        on
          ? "손가락은 화면을 옮겨요. 펜이나 마우스로는 그대로 그려요."
          : "손가락으로 그려요. 화면은 두 손가락으로 옮겨요.",
      );
    },
    [show],
  );
  const chooseViewLock = useCallback(
    (on: boolean) => {
      setViewLock(on);
      show(
        on
          ? "화면을 고정했어요. 확대·축소 버튼은 그대로 쓸 수 있어요."
          : "화면 고정을 풀었어요.",
      );
    },
    [show],
  );
  const [shape, setShape] = useState<ShapeKind>(prefs.shape);
  const [shapeFill, setShapeFill] = useState<ShapeFill>(prefs.shapeFill);
  // 고른 노트 색이 노트에서 빠졌으면 기본 잉크로 돌아간다.
  const ink = isKnownInk(chosenInk, note.colors) ? chosenInk : INKS[0].color;
  useEffect(
    () =>
      saveToolPrefs({
        tool,
        ink,
        widthLevel,
        customWidth,
        font,
        brush,
        shape,
        shapeFill,
        pressure: pressureOn,
        penOnly,
        viewLock,
        eraserLevel,
        eraserWidth,
        eraserMode,
        eraseFilter,
        paintLevel,
        paintWidth,
        paintOpacity,
        paintSoft,
        recentInks,
        selectMine,
        selectLasso,
      }),
    [
      tool,
      ink,
      widthLevel,
      customWidth,
      font,
      brush,
      shape,
      shapeFill,
      pressureOn,
      penOnly,
      viewLock,
      eraserLevel,
      eraserWidth,
      eraserMode,
      eraseFilter,
      paintLevel,
      paintWidth,
      paintOpacity,
      paintSoft,
      recentInks,
      selectMine,
      selectLasso,
    ],
  );
  const [scale, setScale] = useState(0.5);
  const [zoom, setZoom] = useState<Zoom>("fit");
  // 보기 돌리기·뒤집기: 이 탭의 메모리에만 둔다(서버·저장소·계정 설정에 넣지 않는다). 새로고침하면 원위치.
  const [view, setView] = useState<ViewTransform>(VIEW_IDENTITY);
  // 원위치·맞추기를 누를 때마다 하나씩 늘어 종이 맨 위로 보낸다(PageView home)
  const [home, setHome] = useState(0);
  const { node: viewNews, announce: announceView } = useAnnouncer();
  const rotate = useCallback(
    (dir: 1 | -1) => {
      setView((v) => rotateView(v, dir));
      announceView(`${dir > 0 ? "" : "반"}시계 방향으로 90도 돌렸어요`);
    },
    [announceView],
  );
  const flip = useCallback(() => {
    setView(mirrorView);
    announceView(view.mirror ? "뒤집기를 풀었어요" : "좌우로 뒤집었어요");
  }, [view.mirror, announceView]);
  const resetView = useCallback(() => {
    setView(VIEW_IDENTITY);
    setHome((n) => n + 1);
    announceView("원위치");
  }, [announceView]);
  /** 단추·단축키로 바꾸는 배율(핀치·Ctrl+휠은 연속이라 알리지 않는다) */
  const chooseZoom = useCallback(
    (z: Zoom) => {
      setZoom(z);
      if (z === "fit") setHome((n) => n + 1);
      announceView(z === "fit" ? "화면에 맞췄어요" : `${Math.round(z * 100)}%`);
    },
    [announceView],
  );
  const [focusId, setFocusId] = useState<string | null>(null);
  const [editingBoxId, setEditingBoxId] = useState<string | null>(null);
  const clearFocus = useCallback(() => setFocusId(null), []);

  // 장(날짜)마다 새 문서. 자정 교체 때 날짜가 바뀌면 새 방으로 옮겨 간다.
  const doc = useMemo(() => new Y.Doc(), [note.page.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // 내 변경에 붙이는 표식(되돌리기는 이것만 추적한다)
  const origin = useMemo(() => ({ local: true }), []);
  const history = useUndo(doc, origin);
  // 사진: 끄는 동안의 자리(놓을 때 한 번만 문서에 쓴다)
  const [photoDrag, setPhotoDrag] = useState<PhotoDrag | null>(null);
  // 사진 패널: 내 화면에서만 숨긴 사진(저장하지 않는다), 패널에서 올려 둔 사진
  const [hiddenPhotos, setHiddenPhotos] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [highlightPhoto, setHighlightPhoto] = useState<string | null>(null);
  const toggleHiddenPhoto = useCallback((id: string) => {
    setHiddenPhotos((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  /** 사진 손잡이가 뜨게 선택·이동 도구로. 바꿨으면 true */
  const selectForPhoto = () => {
    const switched = toolRef.current !== "select";
    setTool("select");
    return switched;
  };
  const photoPicker = usePhotoPicker({
    doc,
    noteId: note.id,
    author: note.me.nickname,
    origin,
    scale,
    view,
    // 붙이자마자 옮기거나 크기를 바꿀 수 있게 선택·이동 도구로. 도구가 바뀌었으면 알림에서 말한다(#443-29)
    onPlaced: () => (selectForPhoto() ? TOOL_SWITCHED : undefined),
    show,
  });
  // 알림의 「되돌리기」는 그 빼기가 되돌리기 맨 위일 때만 둔다(#443-12)
  const keymap = useKeymap();
  const photoRemoved = useCallback(
    (step: UndoStep, byKey: boolean) => {
      const action = { label: "되돌리기", onClick: history.undo };
      // 키로 뺐으면 단추까지 Tab 으로 가지 않아도 되게 단축키를 함께 말한다(#452)
      show(`사진을 뺐어요${byKey ? keyHint(keymap, "undo") : ""}`, action);
      history.whenBuried(step, () => drop(action));
    },
    [history, show, drop, keymap],
  );
  // 도형 곡선을 찍는 중이면 되돌리기는 획 대신 마지막으로 찍은 점을 지운다.
  const curveControl = useRef<{ undoPoint: () => void } | null>(null);
  const [curvePoints, setCurvePoints] = useState(0);
  const undo = useCallback(() => {
    if (curvePoints > 0 && curveControl.current)
      curveControl.current.undoPoint();
    else history.undo();
  }, [curvePoints, history]);
  // 곡선 중에는 다시하기를 쉰다(되돌린 획이 곡선 위로 돌아오지 않게)
  const redo = useCallback(() => {
    if (curvePoints === 0) history.redo();
  }, [curvePoints, history]);

  // 두 손가락으로 톡: 되돌리기, 세 손가락: 다시하기(Procreate·GoodNotes 방식)
  const onFingerTap = useCallback(
    (fingers: number) => {
      if (fingers === 2) {
        if (history.canUndo || curvePoints > 0) undo();
        else show("되돌릴 것이 없어요.");
      } else if (fingers === 3) {
        if (history.canRedo && curvePoints === 0) redo();
        else show("다시 할 것이 없어요.");
      }
    },
    [history.canUndo, history.canRedo, curvePoints, undo, redo, show],
  );

  // 레이어: 지금 그리는 레이어는 연결마다 따로다. 고른 레이어가 사라지면 맨 위 레이어로.
  const layers = useLayerList(doc);
  const [chosenLayer, setChosenLayer] = useState<string | null>(null);
  // 레이어 탭에서 올리거나 고른 레이어를 화면에 표시한다. 고르면 잠깐(폰처럼 올릴 수 없을 때도 보이게).
  const [highlightLayer, setHighlightLayer] = useState<string | null>(null);
  const highlightTimer = useRef<number | undefined>(undefined);
  // 지금 마우스를 올려 둔 레이어(고른 뒤 잠깐 표시가 끝나도 올려 둔 동안은 계속 표시)
  const hoveredLayer = useRef<string | null>(null);
  const highlight = useCallback((id: string | null) => {
    hoveredLayer.current = id;
    window.clearTimeout(highlightTimer.current);
    setHighlightLayer(id);
  }, []);
  const pickLayer = useCallback((id: string) => {
    setChosenLayer(id);
    setHighlightLayer(id);
    window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(
      () => setHighlightLayer(hoveredLayer.current),
      1500,
    );
  }, []);
  useEffect(() => () => window.clearTimeout(highlightTimer.current), []);
  const currentLayer =
    layers.find((l) => l.id === chosenLayer)?.id ??
    layers[layers.length - 1].id;
  // 내 화면에서만 숨긴 레이어(이 브라우저에 노트·날짜별로 기억)
  const [hiddenState, setHiddenState] = useState(() => ({
    date: note.page.key,
    set: loadHiddenLayers(note.id, note.page.key),
  }));
  const hiddenLayers =
    hiddenState.date === note.page.key
      ? hiddenState.set
      : loadHiddenLayers(note.id, note.page.key);
  const toggleHidden = useCallback(
    (id: string) => {
      const next = new Set(hiddenLayers);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveHiddenLayers(note.id, note.page.key, next);
      setHiddenState({ date: note.page.key, set: next });
    },
    [hiddenLayers, note.id, note.page.key],
  );
  const edit = useEditTools(
    doc,
    tool,
    origin,
    hiddenLayers,
    scale,
    currentLayer,
    eraserR,
    selectMine ? note.me.nickname : null,
    selectLasso,
    {
      additive: selectAdd,
      eraserMode,
      eraseFilter,
      onSelectionDeleted: () => show("고른 것을 지웠어요."),
    },
  );
  // 누른 단추는 선택과 함께 사라지므로 초점이 거기 있었으면 선택 도구 버튼으로 옮긴다
  const deleteFromButton = useCallback(() => {
    edit.deleteSelected();
    document
      .querySelector<HTMLElement>('.toolbar button[aria-label^="선택·이동"]')
      ?.focus({ preventScroll: true });
  }, [edit]);
  const askClear = useCallback(() => {
    const n = edit.clearTargets().length;
    if (n === 0) show("지울 획이 없어요.");
    else setConfirmClear(n);
  }, [edit, show]);
  const clearPage = useCallback(() => {
    setConfirmClear(null);
    // 앞의 작업과 합쳐지지 않게 끊고 한 단계로 지운다(되돌리기 한 번으로 되살아난다)
    history.stopCapturing();
    const n = edit.clearAll();
    history.stopCapturing();
    if (n > 0) show(`획 ${n}개를 지웠어요.`, { label: "되돌리기", onClick: undo });
  }, [edit, history, show, undo]);

  // 장이 바뀌는 순간 저장하지 못한 편집 수(#268). 새 페이지 알림에 붙인다.
  const lostEdits = useRef<LostEdits | null>(null);
  // 지금 말한 새 페이지 알림. 그 뒤에 온 버린 수는 이 알림에 붙여 다시 띄운다.
  const rolledNotice = useRef<{ text: string; action?: ToastAction } | null>(
    null,
  );
  // 두 알림 모두 놓치면 「쓴 것이 다 지워졌다」로 읽혀, 다음 입력 뒤에도 한동안 남긴다(#280)
  const onEditsLost = useCallback(
    (count: number) => {
      const showing = kept();
      const add = showing ? addToShown : addLost;
      lostEdits.current = add(lostEdits.current, count, Date.now());
      const rolled = showing === "rolled" ? rolledNotice.current : null;
      if (rolled)
        show(
          rolledText(rolled.text, lostEdits.current, Date.now()),
          rolled.action,
          "rolled",
        );
      else show(lostText(), undefined, "lost");
    },
    [show, kept],
  );
  // 새 페이지 알림. 앞 장에 남은 것이 있으면 「지난 페이지 보기」를 붙인다.
  const showRolled = useCallback(
    (base: string, left: Pick<LeftPage, "key" | "written">) => {
      // 빈 장은 기록에 남지 않아 볼 것이 없다. 남았는지 모르면 기록 목록을 연다.
      const history = `/note/${note.id}/history`;
      const action =
        left.written === false
          ? undefined
          : {
              label: "지난 페이지 보기",
              onClick: () =>
                goRef.current(left.written ? `${history}/${left.key}` : history),
            };
      const now = Date.now();
      const text = rolledText(base, lostEdits.current, now);
      // 이 알림에 붙지 않은 낡은 수는 뒤에 이어 세지 않는다
      if (text === base) lostEdits.current = null;
      rolledNotice.current = { text: base, action };
      show(text, action, "rolled");
    },
    [show, note.id],
  );
  const notifyRolled = useCallback(
    (left: LeftPage) =>
      showRolled(
        left.rescheduled
          ? "새 페이지가 열렸어요. 만든 사람이 새 페이지 시각을 바꿨어요"
          : "새 페이지가 열렸어요",
        left,
      ),
    [showRolled],
  );
  const { hold: holdRolledNotice, keepForReload } = useRolledNotice(
    note.id,
    note.page.key,
    note.sealHour,
    doc,
    notifyRolled,
  );

  // 오늘 장이 아니라고 닫혔거나 자정이 지났을 때 서버의 오늘 날짜를 다시 확인한다.
  const reconnectRef = useRef<() => void>(() => {});
  const abandonSwitchRef = useRef<() => void>(() => {});
  const retryTimer = useRef<number | undefined>(undefined);
  const refreshToday = useCallback(async () => {
    window.clearTimeout(retryTimer.current);
    if (newVersionRef.current) {
      keepForReload();
      window.location.reload();
      return;
    }
    try {
      // 참여하지 않는 조회: 그 사이 나간 사람이 이 읽기로 다시 참여자가 되면 안 된다(#404)
      const fresh = await api<NoteDetail>(`/api/notes/${note.id}?join=false`);
      if (fresh.page.key !== note.page.key) setNote(fresh);
      // 날짜가 그대로면(시계 차이 등) 잠시 뒤 같은 장으로 다시 붙는다.
      else {
        abandonSwitchRef.current();
        retryTimer.current = window.setTimeout(
          () => reconnectRef.current(),
          3000,
        );
      }
    } catch (e) {
      const stop = refreshStop(e);
      if (stop) return setFatal(stop);
      // 네트워크 오류는 화면을 굳히지 않고 다시 시도한다.
      abandonSwitchRef.current();
      retryTimer.current = window.setTimeout(() => void refreshToday(), 5000);
    }
  }, [note.id, note.page.key, keepForReload]);
  useEffect(() => () => window.clearTimeout(retryTimer.current), []);

  const setNoteColors = useCallback(
    (colors: string[]) => setNote((n) => ({ ...n, colors })),
    [],
  );
  // 알림을 받은 횟수. 값이 그대로인 알림(다시 허용)에도 열어 둔 참여자 목록을 다시 읽게 한다
  const [infoSeq, setInfoSeq] = useState(0);
  const setNoteInfo = useCallback((info: NoteInfo) => {
    setNote((n) => ({ ...n, ...info }));
    setInfoSeq((seq) => seq + 1);
  }, []);
  // 종이: 서버가 확인한 종이와 보이는 종이를 따로 갖는다(규칙은 paperSync.ts). 바꾸기는 화면에 바로 얹고 저장한다.
  const { paper, sync: paperSync } = usePaperSync(note.id, initial.paper);
  const onNotePaper = useCallback(
    (raw: unknown, snapshot: boolean) =>
      snapshot ? paperSync.snapshot(raw) : paperSync.notice(raw),
    [paperSync],
  );
  const changePaper = useCallback(
    async (change: PaperChange) => {
      if (!(await paperSync.change(change))) {
        show("종이를 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.");
        return;
      }
      // 모양·여백·기본 색은 고른 칸의 선택 상태가 읽힌다. 직접 만든 색은 만들기 화면이 닫혀 알릴 자리가 없다.
      if (change.color && isCustomPaperColor(change.color))
        show("종이 색을 바꿨어요");
    },
    [paperSync, show],
  );
  // 주인이 봉인 시각을 바꿨다: 지금 장이면 봉인 예정 시각을 바꿔 카운트다운을 맞춘다(장이 바뀌면 page_rolled가 온다)
  const onNotePageChange = useCallback(
    (change: { key: string; dueAt: string; sealHour: number }) =>
      setNote((n) =>
        n.page.key === change.key
          ? { ...n, sealHour: change.sealHour, page: { ...n.page, dueAt: change.dueAt } }
          : { ...n, sealHour: change.sealHour },
      ),
    [],
  );
  const {
    provider,
    status,
    synced,
    queuePosition,
    reconnect,
    switching,
    abandonSwitch,
    confirmedAll,
  } = useRealtime({
    noteId: note.id,
    pageKey: note.page.key,
    doc,
    onNotToday: refreshToday,
    onFatal: setFatal,
    onNoteColors: setNoteColors,
    onNotePaper,
    onNotePage: onNotePageChange,
    onNoteInfo: setNoteInfo,
    onEditsLost,
  });
  reconnectRef.current = reconnect;
  abandonSwitchRef.current = abandonSwitch;
  // 내지 이미지: 응답을 받은 뒤에만 배경이 바뀌고(낙관 표시 없음), 연결이 끊기면 쓸 수 없다
  const paperImage = usePaperImage({
    noteId: note.id,
    accept: paperSync.notice,
    connected: status === "connected",
    show,
  });
  // 끊긴 채 쓴 것이 남아 있으면 탭을 떠나기 전에 묻는다(#250). 이 화면은 늘 쓸 수 있는 오늘 장이다.
  const unsent = useUnsentChanges(
    doc,
    provider,
    status === "connected" && synced,
    {
      readOnly: false,
      blocked: fatal !== null || queuePosition !== null,
    },
    confirmedAll,
  );
  useLeaveWarning(unsent > 0);
  const notifySaved = useCallback(() => show(SAVED_AFTER_DROP), [show]);
  useSavedAfterDrop(
    doc,
    !switching && status === "connected" && synced,
    status === "offline" || status === "reconnecting",
    unsent,
    notifySaved,
  );
  const online = useOnline();
  const leaveGuard = useInAppLeaveGuard(unsent > 0);
  // 새로고침·브라우저 확인으로 떠나도 돌아오면 알리게 표시만 적는다(#443-6). 화면이 되살아나면(bfcache) 변경도 남아 있어 거둔다
  useEffect(() => {
    const onPageHide = () => rememberLeftUnsent(note.id, note.page.key, unsent);
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) takeLeftUnsent(note.id, note.page.key);
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [note.id, note.page.key, unsent]);
  // 지난번에 확인하지 못한 변경을 두고 이 장을 떠났으면 한 번 알린다(#432)
  useEffect(() => {
    if (takeLeftUnsent(note.id, note.page.key))
      show(leftUnsentText, undefined, "leftUnsent");
  }, [note.id, note.page.key, show]);
  const { leaveApp, go } = leaveGuard;
  useEffect(() => {
    goRef.current = go;
  }, [go]);
  // ‘다시 연결’ 단추는 화면과 함께 사라지므로 노트로 돌아오면 제목에 초점을 둔다
  const rejoined = useRef(false);
  useEffect(() => {
    if (fatal || !rejoined.current) return;
    rejoined.current = false;
    titleRef.current?.focus();
  }, [fatal]);
  const rejoin = useCallback(() => {
    rejoined.current = true;
    setFatal(null);
    reconnect();
  }, [reconnect]);
  const presence = usePresence(provider, note.me);
  const { setEditing } = presence;
  // 화면 낭독기에는 다른 참여자의 입장·나감만 알린다(그리기·커서는 알리지 않는다, #176)
  const { node: peerNews, announce: announcePeer } = useAnnouncer();
  usePeerNotices(presence.peers, note.me.nickname, synced, announcePeer);
  const newVersion = useNewVersion(status);
  newVersionRef.current = newVersion;

  // 들어와 동기화가 끝나면, 지난번에 비워 둔 채 나간 내 빈 상자를 정리한다. 장(문서)마다 한 번만 한다.
  // 비워 둔 상자는 새로고침하거나 나갈 때만 남으므로, 다시 연결됐다고 또 돌지 않는다.
  // 내가 지금 고치는 상자와 다른 탭에서 쓰고 있는 상자(접속자 정보가 들어올 틈을 둔다)는 남긴다.
  const editorsRef = useRef(presence.editors);
  editorsRef.current = presence.editors;
  const editingBoxIdRef = useRef(editingBoxId);
  editingBoxIdRef.current = editingBoxId;
  const cleanedDoc = useRef<Y.Doc | null>(null);
  useEffect(() => {
    if (!synced || cleanedDoc.current === doc) return;
    const timer = window.setTimeout(() => {
      cleanedDoc.current = doc;
      const editing = new Set(editorsRef.current.keys());
      if (editingBoxIdRef.current) editing.add(editingBoxIdRef.current);
      removeLeftoverEmptyBoxes(doc, note.me.nickname, editing);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [synced, doc, note.me.nickname]);

  // 서버 알림을 놓쳐도 자정이 지나면 스스로 오늘 장을 다시 확인한다.
  useEffect(() => {
    const wait =
      new Date(note.page.dueAt).getTime() - (Date.now() + clockOffset) + 3000;
    const timer = window.setTimeout(refreshToday, Math.max(1000, wait));
    return () => window.clearTimeout(timer);
  }, [note.page.dueAt, clockOffset, refreshToday]);

  // 폰에서 손가락이 화면만 옮기는 동안에는 그리는 도구를 든 채로도 글 상자를 두 번 두드려 읽을 만하게 키운다(#452).
  // 선택·글씨 도구는 두드리면 고치기가 되어 이미 키우고, 손가락이 긋는 동안에는 점이 남아 하지 않는다.
  const peekBoxId = useBoxPeek(phone && !viewLock && fingerMoves && tool !== "select" && tool !== "text");
  useReadableEditing({ doc, boxId: editingBoxId ?? peekBoxId, enabled: phone && !viewLock, zoom, scale, setZoom });

  const onEditing = useCallback(
    (boxId: string | null) => {
      setEditingBoxId(boxId);
      setEditing(boxId);
    },
    [setEditing],
  );

  const chooseFont = useCallback(
    (id: string) => {
      setFont(id);
      // 편집 중인 상자가 있으면 그 상자에도 바로 적용한다(내 작업이라 되돌릴 수 있음).
      if (editingBoxId) {
        // 폰에서 만든 큰 상자는 글꼴을 바꿔도 크게 남는다(#434)
        const box = readTextBoxes(doc).find((b) => b.id === editingBoxId);
        const large = !!box && box.fontSize > fontOf(box.font).size;
        updateTextBox(
          doc,
          editingBoxId,
          { font: id, fontSize: newBoxFontSize(id, large) },
          origin,
        );
      }
    },
    [doc, editingBoxId, origin],
  );

  const makeTextBox = useCallback(
    (p: Point) => {
      const id = createTextBoxAt(
        doc,
        p,
        { color: ink, author: note.me.nickname, font, large: phone },
        origin,
      );
      setFocusId(id);
    },
    [doc, ink, note.me.nickname, origin, font, phone],
  );

  // 폭 손잡이의 넓힌 영역을 손가락·펜으로 톡 누른 자리: 지면을 톡 누른 것처럼 새 상자를 만든다(#383)
  const paperTap = useCallback(
    (p: Point, e: { pointerType: string; clientX: number; clientY: number }) => {
      if (e.pointerType !== "mouse") primeKeyboard(e.clientX, e.clientY);
      makeTextBox(p);
    },
    [makeTextBox],
  );

  const textTool = useMemo<PointerTool>(() => {
    const make = makeTextBox;
    // 손가락은 뗄 때 만든다: 둘째 손가락이 닿아 화면 옮기기·확대가 되면 상자 없이 거둔다(#365)
    let pressed: Point | null = null;
    return {
      down(p, e) {
        // 휴대폰 키보드는 탭 처리 중에만 띄울 수 있다(앱 안 브라우저). 편집기는 다시 그린 뒤에 포커스를 받는다.
        if (e.pointerType !== "mouse") primeKeyboard(e.clientX, e.clientY);
        if (e.pointerType === "touch") pressed = p;
        else make(p);
        return true;
      },
      up(_p, e) {
        const p = pressed;
        pressed = null;
        if (!p) return;
        if (e.type === "pointercancel") releaseKeyboard();
        else make(p);
      },
      cancel() {
        if (!pressed) return;
        pressed = null;
        releaseKeyboard();
      },
    };
  }, [makeTextBox]);

  // 건의와 함께 보내는 화면 상태. 펜 전용 모드(손 버튼)·화면 고정처럼 켜 둔 줄 모르는 설정 때문에 '안 된다'는 건의를 가려내려고.
  const layerNow = layers.find((l) => l.id === currentLayer);
  const suggestionContext = (): SuggestionContext => ({
    tool,
    shape: tool === "shape" ? shape : null,
    fingerMoves,
    penOnly,
    penSeen,
    viewLock,
    zoom: String(zoom),
    scale: Math.round(scale * 100) / 100,
    focusMode: focus,
    dock,
    layer: layerNow?.name ?? null,
    layerLocked: layerNow?.locked ?? false,
    layerHidden: hiddenLayers.has(currentLayer),
    editingTextBox: editingBoxId !== null,
    connection: status,
    synced,
    pageKey: note.page.key,
  });

  // 단축키(page/shortcuts.ts). 사용자가 바꿀 수 있어 키를 직접 보지 않고 지금 단축키 표에서 동작을 찾는다.
  // 계정에 둔 단축키를 받아 온다(그 전에는 이 브라우저의 사본)
  useEffect(() => {
    void fetchKeymap();
  }, []);
  const [keysOpen, setKeysOpen] = useState(false);
  const heldAfterTyping = useTypingHold(note.page.key);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.isComposing) return;
      const combo = comboOf(e);
      // 글 상자 안과 그 서식 막대에서는 되돌리기·다시하기만 받는다. 도구 막대와 같은 이력이다(#309·#316·#336)
      if (!combo) return;
      const action = keyRoute(keymap, combo, keyTargetOf(e.target));
      // 표에 없는 표준 되돌리기 키: 브라우저 자체 되돌리기(글 상자 글을 지운다)만 막는다(#338)
      if (action === "block") return e.preventDefault();
      if (!action || heldAfterTyping(combo)) return;
      // 누르고 있으면 되풀이되는 것은 되돌리기·다시 하기·확대·축소만
      if (e.repeat && !["undo", "redo", "zoomIn", "zoomOut"].includes(action))
        return;
      switch (action) {
        case "undo":
          undo();
          break;
        case "redo":
          redo();
          break;
        case "delete":
          // 고른 것이 없으면 키를 그대로 둔다
          if (!hasSelection(edit.selected)) return;
          edit.deleteSelected();
          break;
        case "zoomIn":
          chooseZoom(stepZoom(scale, 1));
          break;
        case "zoomOut":
          chooseZoom(stepZoom(scale, -1));
          break;
        case "zoomFit":
          chooseZoom("fit");
          break;
        case "focus":
          toggleFocus(!focus);
          break;
        case "rotateCw":
          rotate(1);
          break;
        case "rotateCcw":
          rotate(-1);
          break;
        case "mirror":
          flip();
          break;
        case "viewReset":
          resetView();
          break;
        case "eyedropper":
          setPicking(true);
          break;
        case "help":
          // 집중 모드에서는 단축키 버튼이 없다
          if (focus) return;
          setKeysOpen((v) => !v);
          break;
        default:
          setTool(action);
      }
      e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keymap, undo, redo, edit, scale, focus, toggleFocus, heldAfterTyping, chooseZoom, rotate, flip, resetView]);

  const rename = useCallback(
    async (name: string) => {
      try {
        const res = await api<{ name: string }>(`/api/notes/${note.id}`, {
          method: "PATCH",
          body: JSON.stringify({ name }),
        });
        setNote((n) => ({ ...n, name: res.name }));
        show(`노트 이름을 바꿨어요: ${res.name}`);
      } catch (e) {
        show(e instanceof ApiError ? e.message : "이름을 바꾸지 못했어요");
      }
    },
    [note.id, show],
  );

  const changeSealHour = useCallback(
    async (sealHour: number) => {
      const releaseRolledNotice = holdRolledNotice();
      // 응답이 올 때는 새 장일 수 있어, 쓰던 장의 상태는 보내기 전에 잡는다. 맞추기 전의 빈 문서는 믿지 않는다.
      const wasSynced = synced;
      let saidKey: string | undefined;
      try {
        const res = await api<{ sealHour: number; page: NoteDetail["page"] }>(
          `/api/notes/${note.id}`,
          { method: "PATCH", body: JSON.stringify({ sealHour }) },
        );
        setNote((n) => ({ ...n, sealHour: res.sealHour, page: res.page }));
        // 장 키가 바뀌었으면 쓰던 장이 방금 보관된 것이다
        const archived = res.page.key !== note.page.key;
        if (archived) saidKey = res.page.key;
        const hour = `${String(res.sealHour).padStart(2, "0")}:00`;
        if (!archived) {
          show(
            `새 페이지가 열리는 시각을 ${hour}으로 바꿨어요. 지금 페이지는 ${formatUpcoming(new Date(res.page.dueAt).getTime(), Date.now() + clockOffset)}에 보관돼요`,
          );
          return;
        }
        // 바로 보관했으면 함께 있던 사람과 같은 새 페이지 알림 하나로 말한다(#212, #425). 빈 장은 기록에 남지 않는다.
        const written = !isPageBlank(doc) ? true : wasSynced ? false : null;
        showRolled(
          `새 페이지가 열렸어요. 새 페이지 시각을 ${hour}으로 바꿨어요` +
            (written === false ? ". 빈 페이지라 기록에는 남지 않아요" : ""),
          { key: note.page.key, written },
        );
      } catch {
        show("시각을 바꾸지 못했어요. 잠시 뒤 다시 해 주세요.");
      } finally {
        releaseRolledNotice(saidKey);
      }
    },
    [note.id, note.page.key, doc, synced, show, showRolled, holdRolledNotice, clockOffset],
  );
  const changeLimit = useCallback(
    async (memberLimit: number | null) => {
      try {
        const res = await api<{ memberLimit: number | null }>(
          `/api/notes/${note.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({ memberLimit }),
          },
        );
        setNote((n) => ({ ...n, memberLimit: res.memberLimit }));
        show(
          res.memberLimit === null
            ? "정원을 무제한으로 바꿨어요"
            : `정원을 ${res.memberLimit}명으로 바꿨어요`,
        );
      } catch (e) {
        show(e instanceof ApiError ? e.message : "정원을 바꾸지 못했어요");
      }
    },
    [note.id, show],
  );

  const addColor = useCallback(
    async (color: string) => {
      try {
        const res = await api<{ colors: string[] }>(
          `/api/notes/${note.id}/colors`,
          {
            method: "POST",
            body: JSON.stringify({ color }),
          },
        );
        setNote((n) => ({ ...n, colors: res.colors }));
        show(`노트 색을 더했어요 ${color}`);
      } catch (e) {
        show(e instanceof ApiError ? e.message : "색을 더하지 못했어요");
        throw e;
      }
    },
    [note.id, show],
  );

  // 스포이트로 집은 색: 아는 색이면 바로, 아니면 노트 색으로 더한 뒤 잉크로
  const onPick = useCallback(
    (color: string) => {
      setPicking(false);
      if (isKnownInk(color, note.colors)) {
        setInk(color);
        show(`색을 집었어요 ${color}`);
        return;
      }
      void addColor(color).then(() => setInk(color));
    },
    [note.colors, addColor, setInk, show],
  );
  const removeColor = useCallback(
    async (color: string) => {
      try {
        const res = await api<{ colors: string[] }>(
          `/api/notes/${note.id}/colors/${color.slice(1)}`,
          { method: "DELETE" },
        );
        setNote((n) => ({ ...n, colors: res.colors }));
        show(`노트 색을 뺐어요 ${color}`);
      } catch (e) {
        show(e instanceof ApiError ? e.message : "색을 빼지 못했어요");
      }
    },
    [note.id, show],
  );

  const deleteNote = useCallback(async () => {
    setDeleting(true);
    try {
      await api<void>(`/api/notes/${note.id}`, { method: "DELETE" });
      await leaveApp();
      navigate("/", {
        state: { ...ARRIVE_AT_TITLE.state, notice: noteDeletedNotice(note.name) },
      });
    } catch {
      setDeleting(false);
      setConfirmDelete(false);
      show("노트를 지우지 못했어요");
    }
  }, [note.id, note.name, navigate, show, leaveApp]);

  const leaveNote = useCallback(async () => {
    setLeaving(true);
    try {
      await api<void>(`/api/notes/${note.id}/leave`, { method: "POST" });
      await leaveApp();
      navigate("/", {
        state: { ...ARRIVE_AT_TITLE.state, notice: noteLeftNotice(note.name) },
      });
    } catch (e) {
      setLeaving(false);
      setConfirmLeave(false);
      // 서버가 답하지 못한 실패(fetch가 던진 TypeError)는 연결이 끊긴 것이다
      show(e instanceof ApiError ? e.message : "연결이 끊겨 나가지 못했어요. 다시 연결되면 눌러 주세요");
    }
  }, [note.id, note.name, navigate, show, leaveApp]);

  const share = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(note.url);
      show("링크 복사됨");
    } catch {
      window.prompt("이 링크를 복사해 건네주세요", note.url);
    }
  }, [note.url, show]);

  if (fatal === "closed" || fatal === "suspended" || fatal === "kicked")
    return <ErrorScreen kind={fatal} detail={blockedDetail ?? undefined} />;
  // 다른 탭에서 로그아웃했다(실시간이 다시 붙을 때 4401, 장 교체 재조회가 401)
  if (fatal === "unauthorized")
    return (
      <ErrorScreen
        kind="unauthorized"
        href={kakaoLoginHref(`/note/${note.id}`)}
      />
    );
  // 같은 사람이 다른 탭에서 노트를 나갔다
  if (fatal === "left") return <ErrorScreen kind="left" />;
  if (fatal === "crowded") return <ErrorScreen kind="crowded" />;
  // 수용 인원이 가득 찼거나 자리 비움으로 나갔다: 사람이 누를 때만 새로 접속한다.
  if (fatal === "full" || fatal === "away")
    return <ErrorScreen kind={fatal} onAction={rejoin} />;
  if (fatal)
    return <ErrorScreen kind={fatal === "notFound" ? "missing" : "server"} />;
  if (queuePosition !== null)
    return (
      <MessageCard
        role="status"
        kicker="잠시만요!"
        title="사람이 많아 잠시 기다려 주세요"
        desc={
          <>
            지금 <strong>{queuePosition}번째</strong>예요. 차례가 오면 노트가
            저절로 열려요.
          </>
        }
      />
    );

  return (
    <div className="note-screen" data-focus={focus || undefined}>
      {/* 집중 모드에서는 머리글·아래 칩을 아예 그리지 않는다(툴바만 남는다) */}
      {!focus && (
        <NoteHeader
          titleRef={titleRef}
          note={note}
          page={note.page}
          clockOffset={clockOffset}
          peers={uniquePeople(presence.peers, note.me.nickname)}
          onRename={rename}
          onShare={share}
          settings={
            <>
              <PaperButton
                paper={paper}
                onChange={(c) => void changePaper(c)}
                image={paperImage}
              />
              <MemberLimitControl
                members={{ noteId: note.id, infoSeq, onNotice: show, online: presence.peers.map((p) => p.nickname) }}
                people={[{ nickname: note.me.nickname, color: note.me.color, isMe: true }, ...uniquePeople(presence.peers, note.me.nickname)]}
                memberCount={note.memberCount}
                memberLimit={note.memberLimit}
                editable={note.isOwner}
                onChange={changeLimit}
                onDelete={
                  note.isOwner ? () => setConfirmDelete(true) : undefined
                }
                onLeave={
                  note.isOwner ? undefined : () => setConfirmLeave(true)
                }
              />
              <SealHourControl
                sealHour={note.sealHour}
                openedAt={note.page.openedAt}
                clockOffset={clockOffset}
                editable={note.isOwner}
                onChange={changeSealHour}
              />
            </>
          }
        />
      )}
      <div className="note-body" data-dock={dock}>
        {photoPicker.input}
        <Toolbar
          dock={dock}
          onDock={moveToolbar}
          focus={focus}
          onFocus={toggleFocus}
          tool={tool}
          ink={ink}
          widthLevel={widthLevel}
          canUndo={history.canUndo || curvePoints > 0}
          canRedo={history.canRedo && curvePoints === 0}
          onTool={setTool}
          onInk={setInk}
          onWidth={chooseWidth}
          customWidth={customWidth}
          onCustomWidth={setCustomWidth}
          eraserLevel={eraserLevel}
          eraserWidth={eraserWidth}
          onEraserLevel={chooseEraserLevel}
          onEraserWidth={setEraserWidth}
          eraserMode={eraserMode}
          onEraserMode={setEraserMode}
          eraseFilter={eraseFilter}
          onEraseFilter={setEraseFilter}
          onClearPage={askClear}
          paintLevel={paintLevel}
          paintWidth={paintWidth}
          onPaintLevel={choosePaintLevel}
          onPaintWidth={setPaintWidth}
          paintOpacity={paintOpacity}
          onPaintOpacity={setPaintOpacity}
          paintSoft={paintSoft}
          onPaintSoft={setPaintSoft}
          onUndo={undo}
          onRedo={redo}
          font={font}
          onFont={chooseFont}
          showFont={tool === "text" || editingBoxId !== null}
          brush={brush}
          onBrush={setBrush}
          shape={shape}
          onShape={setShape}
          shapeFill={shapeFill}
          onShapeFill={setShapeFill}
          recentInks={recentInks}
          onEyedropper={() => setPicking(true)}
          pressure={pressureOn}
          onPressure={setPressureOn}
          penOnly={penOnly}
          onPenOnly={setPenOnly}
          selectMine={selectMine}
          onSelectMine={setSelectMine}
          selectLasso={selectLasso}
          onSelectLasso={setSelectLasso}
          noteColors={note.colors}
          onAddColor={addColor}
          onRemoveColor={(c) => void removeColor(c)}
          photoPanel={
            photoPicker.enabled ? (
              <PhotoPanel
                doc={doc}
                origin={origin}
                base={photoBase(note.id)}
                hidden={hiddenPhotos}
                onToggleHidden={toggleHiddenPhoto}
                onHighlight={setHighlightPhoto}
                onAdd={photoPicker.open}
                onRemoved={photoRemoved}
                inStep={history.inStep}
                addBlocked={photoPicker.blocked}
                onPick={() => {
                  if (selectForPhoto()) show(TOOL_SWITCHED);
                }}
              />
            ) : undefined
          }
          layerPanel={
            <LayerPanel
              doc={doc}
              origin={origin}
              current={currentLayer}
              onCurrent={pickLayer}
              onHighlight={highlight}
              hidden={hiddenLayers}
              onToggleHidden={toggleHidden}
            />
          }
        />
        <PageView
          doc={doc}
          paper={paper}
          paperImages={paperImageBase(note.id)}
          tool={tool}
          ink={ink}
          widthLevel={widthLevel}
          customWidth={customWidth}
          brush={brush}
          shape={shape}
          shapeFill={shapeFill}
          picking={picking}
          onPick={onPick}
          eraserRadius={tool === "eraser" ? eraserR : undefined}
          paintWidth={paintPx}
          paintOpacity={paintOpacity}
          paintSoft={paintSoft}
          onCurveChange={setCurvePoints}
          curveControl={curveControl}
          pressureOn={pressureOn}
          fingerScrolls={fingerMoves}
          onPenSeen={onPenSeen}
          viewLocked={viewLock}
          onFingerTap={onFingerTap}
          layer={currentLayer}
          hiddenLayers={hiddenLayers}
          highlightLayer={highlightLayer}
          onDrawBlocked={(reason) =>
            show(
              reason === "locked"
                ? "잠긴 레이어에는 그릴 수 없어요. 레이어에서 잠금을 풀어 주세요."
                : "숨긴 레이어에는 그릴 수 없어요. 레이어에서 다시 보이게 해 주세요.",
            )
          }
          author={note.me.nickname}
          origin={origin}
          pointerTool={tool === "text" ? textTool : edit.pointerTool}
          penEraserTool={edit.eraserTool}
          onScale={setScale}
          zoom={zoom}
          view={view}
          home={home}
          onZoom={setZoom}
          onPointerMove={presence.setCursor}
          overlay={edit.overlay}
          editPreview={edit.live}
          onGestureStart={history.stopCapturing}
          underlay={
            <PhotoImages
              doc={doc}
              base={photoBase(note.id)}
              preview={photoDrag}
              hidden={hiddenPhotos}
              highlight={highlightPhoto}
              scale={scale}
            />
          }
        >
          <TextLayer
            doc={doc}
            tool={tool}
            scale={scale}
            readOnly={false}
            origin={origin}
            focusId={focusId}
            onFocusHandled={clearFocus}
            onEditing={onEditing}
            editors={presence.editors}
            me={note.me.nickname}
            noteColors={note.colors}
            selectedTexts={edit.selected.texts}
            editPreview={edit.live}
            onEditText={() => setTool("text")}
            onPaperTap={paperTap}
          />
          {tool === "select" && (
            <PhotoControls
              doc={doc}
              scale={scale}
              origin={origin}
              onPreview={setPhotoDrag}
              hidden={hiddenPhotos}
              onRemoved={photoRemoved}
              inStep={history.inStep}
            />
          )}
          <Cursors peers={presence.peers} scale={scale} />
        </PageView>
      </div>
      <LongPressName />
      <BottomArea>
        {/* 집중 모드에서는 끊긴 동안의 연결 알약만 남긴다(#442) */}
        <div className="status-corner">
          {/* 장 교체로 다시 붙는 동안은 알약을 그대로 둔다(알림은 새 페이지 알림 하나, #212) */}
          <ConnectionPill
            status={switching ? "connected" : status}
            synced={switching || synced}
            newVersion={newVersion}
            onShow={show}
            quiet={focus}
            pending={unsent > 0}
          />
          {!focus && (
            <>
              <NewsButton />
              <SuggestButton noteId={note.id} context={suggestionContext} />
              <ShortcutsButton open={keysOpen} onOpen={setKeysOpen} />
            </>
          )}
        </div>
        <div className="view-dock" data-keeps-editing="">
          {/* 작은 화면에서 한 알약에 모일 때 상태 쪽과 보기 쪽을 가르는 금(#395) */}
          <span className="dock-sep" aria-hidden="true" />
          {hasSelection(edit.selected) && (
            <DeleteSelectedButton onDelete={deleteFromButton} />
          )}
          <ViewControl
            fingerMoves={fingerMoves}
            onFingerMoves={chooseFingerMoves}
            locked={viewLock}
            onLocked={chooseViewLock}
            addSelect={tool === "select" ? selectAdd : undefined}
            onAddSelect={setSelectAdd}
          />
          <RotateControl
            view={view}
            keymap={keymap}
            onRotate={rotate}
            onMirror={flip}
            onReset={resetView}
            // 작은 화면은 배율 줄을 두지 않는다. 핀치·단축키 확대는 그대로다(#395).
            // 화면 고정 중에는 핀치도 막히므로 그때만 「돌리기」와 함께 펼친다(#425·#428)
            zoom={phone && viewLock ? { percent: Math.round(scale * 100), control: <ZoomControl scale={scale} zoom={zoom} onZoom={chooseZoom} /> } : undefined}
          />
          {!phone && <ZoomControl scale={scale} zoom={zoom} onZoom={chooseZoom} />}
          {viewNews}
          {peerNews}
        </div>
      </BottomArea>
      {confirmDelete && (
        <ConfirmDialog
          title={`노트 지우기 — ‘${note.name}’`}
          confirmLabel="삭제"
          busy={deleting}
          onConfirm={deleteNote}
          onCancel={() => setConfirmDelete(false)}
        >
          <p>
            오늘 페이지와 지난 기록까지 모두 바로 사라지고, 되돌릴 수 없어요.
          </p>
          {note.memberCount > 1 && (
            <p>
              함께 쓰던 참여자 {note.memberCount - 1}명도 더는 볼 수 없어요.
            </p>
          )}
        </ConfirmDialog>
      )}
      {confirmLeave && (
        <ConfirmDialog
          title={`‘${note.name}’에서 나갈까요?`}
          confirmLabel="나가기"
          busy={leaving}
          busyLabel="나가는 중…"
          onConfirm={leaveNote}
          onCancel={() => setConfirmLeave(false)}
          systemFont={unsent > 0 || !online}
        >
          <p>
            {unsent > 0 ? "저장을 확인한 것은" : "내가 그린 것은"} 노트에 그대로 남아요. 받은 링크로 언제든 다시 들어올
            수 있고, 그때는 새 닉네임을 받아요.
          </p>
          {unsent > 0 && (
            <p className="dialog-warn" role="alert">
              {UNSENT_WARNING}
            </p>
          )}
        </ConfirmDialog>
      )}
      {leaveGuard.target !== null && (
        <ConfirmDialog
          title={unsent > 0 ? UNSENT_TITLE : SAVED_TITLE}
          confirmLabel="떠나기"
          danger={unsent > 0}
          cancelLabel="머무르기"
          onConfirm={() => {
            rememberLeftUnsent(note.id, note.page.key, unsent);
            leaveGuard.leave();
          }}
          onCancel={leaveGuard.stay}
          systemFont
        >
          {unsent > 0 ? (
            <>
              <p>저장을 확인한 것은 노트에 그대로 남아요.</p>
              <p className="dialog-warn">{UNSENT_RISK}</p>
            </>
          ) : (
            <p>그린 것은 노트에 그대로 남아요.</p>
          )}
        </ConfirmDialog>
      )}
      {confirmClear !== null && (
        <ConfirmDialog
          title="이 장의 획을 모두 지울까요?"
          confirmLabel="모두 지우기"
          onConfirm={clearPage}
          onCancel={() => setConfirmClear(null)}
        >
          <p>
            {eraseFilter === "pen"
              ? "펜 획"
              : eraseFilter === "highlighter"
                ? "형광펜 획"
                : "획"}{" "}
            {confirmClear}개를 지워요(지금 그리는 레이어만). 글 상자와 사진은
            그대로 둬요. 지운 뒤 되돌리기로 되살릴 수 있어요.
          </p>
        </ConfirmDialog>
      )}
      {toast}
    </div>
  );
}
