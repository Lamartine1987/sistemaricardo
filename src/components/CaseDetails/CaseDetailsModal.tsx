import React, { useState, useEffect } from 'react';
import { DentalCase, UserType, CaseFile } from '../../types';
import { PaymentModal } from '../PaymentModal/PaymentModal';
import { DeliverPlanningModal } from './DeliverPlanningModal';
import { getFileFromCache } from '../../services/fileCache';
import { getStoredWhatsAppConfig, formatPhoneToInternational } from '../../services/whatsapp/whatsappService';
import { 
  X, 
  ArrowLeft,
  Lock, 
  Unlock, 
  Download, 
  User, 
  Phone, 
  CheckCircle2, 
  Clock, 
  FileText, 
  ExternalLink, 
  ShieldCheck, 
  Activity, 
  Award, 
  Trash2, 
  Scan, 
  FileCode, 
  Info, 
  Send, 
  UploadCloud, 
  Sparkles,
  Layers,
  Archive,
  Video,
  MessageCircle,
  Play,
  Image as ImageIcon,
  Camera,
  Maximize2,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';

const isClinicalPhotoFile = (file: CaseFile): boolean => {
  if (file.type === 'CLINICAL_PHOTO') return true;
  const lower = file.name.toLowerCase();
  return /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif)$/i.test(lower);
};

const isClinicalVideoFile = (file: CaseFile): boolean => {
  if (file.type === 'CLINICAL_VIDEO') return true;
  if (file.type === 'PLANNING_VIDEO') return false;
  const lower = file.name.toLowerCase();
  return /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(lower);
};

interface CaseDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  caseItem: DentalCase | null;
  onPaymentSuccess: (caseId: string) => void;
  userType?: UserType;
  onAcceptCase?: (caseId: string) => void;
  onDeleteCase?: (caseId: string) => void;
  onDeliverPlanning?: (
    caseId: string, 
    newFiles: CaseFile[], 
    notes?: string, 
    amount?: number,
    notifyWhatsApp?: boolean,
    videoUrl?: string,
    videoName?: string
  ) => Promise<void> | void;
}

// Auxiliar para converter links do YouTube / Loom / Drive em URL de embed quando aplicável
const getEmbedVideoUrl = (url: string): string | null => {
  const trimmed = url.trim();
  if (trimmed.includes('youtube.com/watch?v=')) {
    const videoId = trimmed.split('v=')[1]?.split('&')[0];
    if (videoId) return `https://www.youtube.com/embed/${videoId}`;
  }
  if (trimmed.includes('youtu.be/')) {
    const videoId = trimmed.split('youtu.be/')[1]?.split('?')[0];
    if (videoId) return `https://www.youtube.com/embed/${videoId}`;
  }
  if (trimmed.includes('loom.com/share/')) {
    const loomId = trimmed.split('loom.com/share/')[1]?.split('?')[0];
    if (loomId) return `https://www.loom.com/embed/${loomId}`;
  }
  if (trimmed.includes('drive.google.com/file/d/')) {
    const match = trimmed.match(/\/file\/d\/([^/]+)/);
    if (match?.[1]) return `https://drive.google.com/file/d/${match[1]}/preview`;
  }
  return null;
};

export const CaseDetailsModal: React.FC<CaseDetailsModalProps> = ({
  isOpen,
  onClose,
  caseItem,
  onPaymentSuccess,
  userType = 'ADMIN',
  onAcceptCase,
  onDeleteCase,
  onDeliverPlanning
}) => {
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [isDeliverPlanningOpen, setIsDeliverPlanningOpen] = useState(false);
  const [resolvedVideoUrl, setResolvedVideoUrl] = useState<string | null>(null);
  const [resolvedMediaUrls, setResolvedMediaUrls] = useState<Record<string, string>>({});
  const [lightboxPhotoIndex, setLightboxPhotoIndex] = useState<number | null>(null);

  // Resolver URLs de fotos e vídeos clínicos do paciente (cache local como fallback seguro)
  useEffect(() => {
    const createdObjUrls: string[] = [];
    let isMounted = true;

    const resolveClinicalMedia = async () => {
      if (!caseItem?.files?.length) {
        if (isMounted) setResolvedMediaUrls({});
        return;
      }

      const mediaFiles = caseItem.files.filter(f => isClinicalPhotoFile(f) || isClinicalVideoFile(f));
      if (mediaFiles.length === 0) {
        if (isMounted) setResolvedMediaUrls({});
        return;
      }

      const urlMap: Record<string, string> = {};
      for (const file of mediaFiles) {
        const isRemoteUrl = Boolean(file.downloadUrl && /^https?:\/\//i.test(file.downloadUrl));
        if (isRemoteUrl) {
          urlMap[file.id] = file.downloadUrl;
          continue;
        }

        const cachedBlob =
          (await getFileFromCache(file.id)) ||
          (await getFileFromCache(`${caseItem.caseCode}_${file.name}`)) ||
          (await getFileFromCache(file.name)) ||
          (file.downloadUrl ? await getFileFromCache(file.downloadUrl) : null);

        if (cachedBlob) {
          const objUrl = URL.createObjectURL(cachedBlob);
          createdObjUrls.push(objUrl);
          urlMap[file.id] = objUrl;
        } else if (file.downloadUrl && file.downloadUrl !== '#') {
          urlMap[file.id] = file.downloadUrl;
        }
      }

      if (isMounted) {
        setResolvedMediaUrls(urlMap);
      }
    };

    resolveClinicalMedia();

    return () => {
      isMounted = false;
      createdObjUrls.forEach(u => URL.revokeObjectURL(u));
    };
  }, [caseItem?.id, caseItem?.caseCode, caseItem?.files]);

  // Resolver vídeo a partir do cache IndexedDB caso necessário ou usar a URL do Firebase Storage
  useEffect(() => {
    let activeObjUrl: string | null = null;
    let isMounted = true;

    const resolveVideo = async () => {
      if (!caseItem?.clinicalPreviewVideoUrl) {
        if (isMounted) setResolvedVideoUrl(null);
        return;
      }

      // Tentar buscar no cache local (caso tenha acabado de ser enviado nesta sessão)
      const cachedBlob =
        (await getFileFromCache(`video_${caseItem.caseCode}`)) ||
        (caseItem.clinicalPreviewVideoName ? await getFileFromCache(caseItem.clinicalPreviewVideoName) : null) ||
        (await getFileFromCache(caseItem.clinicalPreviewVideoUrl));

      if (cachedBlob && isMounted) {
        activeObjUrl = URL.createObjectURL(cachedBlob);
        setResolvedVideoUrl(activeObjUrl);
      } else if (isMounted) {
        setResolvedVideoUrl(caseItem.clinicalPreviewVideoUrl);
      }
    };

    resolveVideo();

    return () => {
      isMounted = false;
      if (activeObjUrl) {
        URL.revokeObjectURL(activeObjUrl);
      }
    };
  }, [caseItem?.clinicalPreviewVideoUrl, caseItem?.clinicalPreviewVideoName, caseItem?.caseCode]);

  // Fechar lightbox ou modal com tecla ESC
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxPhotoIndex !== null) {
          setLightboxPhotoIndex(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, lightboxPhotoIndex]);

  if (!isOpen || !caseItem) return null;

  const clinicalPhotos = caseItem.files.filter(isClinicalPhotoFile);
  const clinicalVideos = caseItem.files.filter(isClinicalVideoFile);
  const hasClinicalMedia = clinicalPhotos.length > 0 || clinicalVideos.length > 0;

  const isPaid =
    caseItem.status === 'APPROVED_PAID' ||
    caseItem.status === 'IN_PRODUCTION' ||
    caseItem.status === 'COMPLETED' ||
    caseItem.payment?.status === 'PAID';

  // Verifica se o laboratório/admin já enviou os arquivos do planejamento ou o vídeo 3D
  const hasDeliveredPlanningFiles =
    caseItem.files.some(f => f.isLocked || f.type === 'GUIDE_STL') ||
    Boolean(caseItem.clinicalPreviewVideoUrl);

  const embedUrl = resolvedVideoUrl ? getEmbedVideoUrl(resolvedVideoUrl) : null;

  const handleOpenWhatsAppFeedback = () => {
    const waConfig = getStoredWhatsAppConfig();
    const adminPhone = formatPhoneToInternational(waConfig.adminPhone || '5511999999999');
    const text = encodeURIComponent(
      `Olá Dr. Ricardo! Assisti ao vídeo da avaliação e planejamento 3D do paciente *${caseItem.patientName}* (${caseItem.caseCode}) na plataforma Implant Precision e gostaria de conversar sobre o caso.`
    );
    window.open(`https://wa.me/${adminPhone}?text=${text}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <>
      <div 
        className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-md overflow-y-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div className="relative w-full max-w-6xl my-auto rounded-2xl bg-white border border-slate-200 overflow-hidden shadow-2xl flex flex-col max-h-[92vh] text-slate-800">
          
          {/* Header Modal */}
          <div className="p-4 sm:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 bg-slate-50/90 relative">
            <div className="flex items-start sm:items-center space-x-3 pr-10 sm:pr-0">
              <div className="p-2 sm:p-2.5 rounded-xl bg-cyan-50 border border-cyan-200 text-cyan-600 shrink-0 mt-0.5 sm:mt-0">
                <Activity className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight font-sans truncate">
                    {caseItem.patientName}
                  </h2>
                  <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 font-medium">
                    {caseItem.caseCode}
                  </span>
                  {caseItem.clinicalPreviewVideoUrl && (
                    <span className="text-[10px] sm:text-[11px] font-sans px-2 sm:px-2.5 py-0.5 rounded-full bg-cyan-50 border border-cyan-200 text-cyan-800 font-bold flex items-center space-x-1">
                      <Video className="w-3 h-3 text-cyan-600" />
                      <span>Vídeo 3D Disponível</span>
                    </span>
                  )}
                  {caseItem.priority === 'URGENT' && (
                    <span className="text-[10px] font-sans px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 font-semibold">
                      URGENTE
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 font-sans mt-0.5 truncate">
                  Solicitante: <span className="text-slate-700 font-medium">{caseItem.dentistName}</span> ({caseItem.dentistCro})
                </p>
              </div>
            </div>

            <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto">
              {/* Botões de Ação por Status */}
              {!hasDeliveredPlanningFiles && !isPaid ? (
                userType === 'ADMIN' ? (
                  <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto">
                    {caseItem.status === 'ANALYSIS' && onAcceptCase && (
                      <button
                        onClick={() => onAcceptCase(caseItem.id)}
                        className="px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-all shadow-xs flex items-center space-x-1.5 active:scale-95 cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Receber & Iniciar</span>
                      </button>
                    )}
                    <button
                      onClick={() => setIsDeliverPlanningOpen(true)}
                      className="px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs transition-all shadow-xs flex items-center space-x-1.5 active:scale-95 cursor-pointer whitespace-nowrap"
                      title="Enviar vídeo de avaliação 3D, Guia STL e Relatório para o dentista"
                    >
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden sm:inline">Enviar Vídeo 3D & Planejamento</span>
                      <span className="sm:hidden">Enviar Vídeo & STL</span>
                    </button>
                    {onDeleteCase && (
                      <button
                        onClick={() => onDeleteCase(caseItem.id)}
                        className="p-1.5 sm:p-2 rounded-xl bg-slate-100 hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
                        title="Excluir este caso"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center flex-wrap gap-2">
                    <div className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl sm:rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-[11px] sm:text-xs font-sans font-medium whitespace-nowrap">
                      <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="hidden sm:inline">
                        {caseItem.status === 'PLANNING'
                          ? 'Planejamento 3D em Andamento'
                          : 'Aguardando Avaliação do Dr. Ricardo'}
                      </span>
                      <span className="sm:hidden">
                        {caseItem.status === 'PLANNING'
                          ? 'Em Planejamento 3D'
                          : 'Aguardando Avaliação'}
                      </span>
                    </div>
                    {onDeleteCase && (
                      <button
                        onClick={() => onDeleteCase(caseItem.id)}
                        className="px-2.5 py-1 sm:py-1.5 rounded-xl bg-slate-100 hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-500 hover:text-red-500 text-xs font-sans transition-all flex items-center space-x-1.5 active:scale-95 shadow-xs cursor-pointer whitespace-nowrap"
                        title="Excluir caso"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Excluir</span>
                      </button>
                    )}
                  </div>
                )
              ) : !isPaid ? (
                userType === 'CLIENT' ? (
                  <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto">
                    <button
                      onClick={() => setIsPaymentOpen(true)}
                      className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold text-xs transition-all shadow-xs flex items-center justify-center space-x-2 cursor-pointer whitespace-nowrap"
                    >
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>Aprovar & Pagar PIX (R$ {caseItem.payment.amount.toFixed(2)})</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto">
                    <button
                      onClick={() => setIsDeliverPlanningOpen(true)}
                      className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs transition-all shadow-xs flex items-center space-x-1.5 active:scale-95 cursor-pointer whitespace-nowrap"
                      title="Enviar ou atualizar vídeo 3D e arquivos do planejamento CAD para o dentista"
                    >
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden sm:inline">Atualizar Vídeo 3D / Guia STL</span>
                      <span className="sm:hidden">Atualizar Vídeo/STL</span>
                    </button>
                    <div className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl sm:rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-sans font-medium whitespace-nowrap shrink-0">
                      <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span className="hidden sm:inline">Aguardando Aprovação e Pagamento</span>
                      <span className="sm:hidden">Aguardando Pagamento</span>
                    </div>
                    {onDeleteCase && (
                      <button
                        onClick={() => onDeleteCase(caseItem.id)}
                        className="p-1.5 sm:p-2 rounded-xl bg-slate-100 hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
                        title="Excluir este caso"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )
              ) : (
                <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto">
                  <div className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-sans font-medium whitespace-nowrap shrink-0">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Projeto Pago & Liberado</span>
                  </div>
                  {userType === 'ADMIN' && (
                    <button
                      onClick={() => setIsDeliverPlanningOpen(true)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-cyan-50 border border-slate-200 hover:border-cyan-200 text-cyan-700 text-xs font-sans font-medium transition-all flex items-center space-x-1.5 active:scale-95 cursor-pointer whitespace-nowrap"
                      title="Enviar vídeo ou arquivos adicionais"
                    >
                      <UploadCloud className="w-3.5 h-3.5 shrink-0" />
                      <span>Vídeo / Arquivos</span>
                    </button>
                  )}
                  {userType === 'ADMIN' && onDeleteCase && (
                    <button
                      onClick={() => onDeleteCase(caseItem.id)}
                      className="p-1.5 sm:p-2 rounded-xl bg-slate-100 hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
                      title="Excluir este caso (Admin)"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}

              {/* Botão Voltar / Fechar Modal de Alta Visibilidade */}
              <button
                onClick={onClose}
                className="absolute top-3.5 right-3.5 sm:relative sm:top-auto sm:right-auto px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 hover:text-slate-900 font-bold text-xs transition-all shadow-xs active:scale-95 cursor-pointer flex items-center space-x-1.5 z-10"
                title="Voltar para a tela anterior"
              >
                <ArrowLeft className="w-4 h-4 text-cyan-700" />
                <span>Voltar</span>
              </button>
            </div>
          </div>

          {/* Body Modal com Scroll */}
          <div className="p-3.5 sm:p-6 overflow-y-auto space-y-4 sm:space-y-6">

            {/* ========================================================================= */}
            {/* 🎥 PLAYER DE VÍDEO DO PLANEJAMENTO 3D DO DR. RICARDO (DESTAQUE NO TOPO)    */}
            {/* ========================================================================= */}
            {resolvedVideoUrl ? (
              <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-cyan-950 border border-cyan-500/30 overflow-hidden shadow-xl text-white">
                {/* Header do Player */}
                <div className="p-4 sm:p-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 rounded-xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
                      <Play className="w-5 h-5 fill-current" />
                    </div>
                    <div>
                      <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                        <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 text-[10px] font-mono font-bold uppercase tracking-wider">
                          Avaliação em Vídeo • Dr. Ricardo Campos
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-sans font-bold flex items-center space-x-1">
                          <Unlock className="w-3 h-3" />
                          <span>Liberado para Visualização</span>
                        </span>
                      </div>
                      <h3 className="text-sm sm:text-base font-extrabold text-white mt-1 font-sans">
                        Apresentação do Planejamento Cirúrgico 3D — {caseItem.patientName}
                      </h3>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 self-start sm:self-auto">
                    {userType === 'ADMIN' && (
                      <button
                        type="button"
                        onClick={() => setIsDeliverPlanningOpen(true)}
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-cyan-200 flex items-center space-x-1.5 transition-colors cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>Substituir Vídeo</span>
                      </button>
                    )}
                    <a
                      href={resolvedVideoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={caseItem.clinicalPreviewVideoName || `Planejamento_3D_${caseItem.caseCode}.mp4`}
                      className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white flex items-center space-x-1.5 transition-colors cursor-pointer"
                      title="Abrir ou baixar vídeo em tela cheia"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-cyan-300" />
                      <span>Abrir / Baixar Vídeo</span>
                    </a>
                  </div>
                </div>

                {/* Área do Vídeo */}
                <div className="bg-black flex items-center justify-center">
                  {embedUrl ? (
                    <iframe
                      src={embedUrl}
                      title={`Planejamento 3D - ${caseItem.patientName}`}
                      className="w-full aspect-video max-h-[460px] border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  ) : (
                    <video
                      src={resolvedVideoUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full max-h-[460px] aspect-video bg-black"
                    />
                  )}
                </div>

                {/* Barra de Aprovação e Dúvidas para o Dentista logo abaixo do Vídeo */}
                <div className="p-4 sm:p-5 bg-slate-950/80 border-t border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-white">
                      {userType === 'CLIENT'
                        ? isPaid
                          ? 'Planejamento aprovado! Seus arquivos STL e PDF estão liberados abaixo.'
                          : 'Assistiu ao vídeo do planejamento 3D do Dr. Ricardo?'
                        : 'O cliente já pode assistir a este vídeo diretamente no painel dele.'}
                    </p>
                    <p className="text-[11px] text-slate-300">
                      {userType === 'CLIENT'
                        ? isPaid
                          ? 'Você pode rever o vídeo acima a qualquer momento durante o preparo cirúrgico.'
                          : 'Aprove o planejamento para desbloquear imediatamente o arquivo STL da Guia Cirúrgica e o Relatório de Perfurações.'
                        : `Arquivo de vídeo: ${caseItem.clinicalPreviewVideoName || 'Apresentação do Planejamento 3D'}`}
                    </p>
                  </div>

                  {userType === 'CLIENT' && (
                    <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={handleOpenWhatsAppFeedback}
                        className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold flex items-center justify-center space-x-1.5 transition-all cursor-pointer flex-1 sm:flex-initial"
                      >
                        <MessageCircle className="w-4 h-4 text-emerald-400" />
                        <span>Tirar Dúvida / Pedir Ajuste</span>
                      </button>

                      {!isPaid && (
                        <button
                          type="button"
                          onClick={() => setIsPaymentOpen(true)}
                          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-extrabold text-xs flex items-center justify-center space-x-2 transition-all shadow-lg cursor-pointer flex-1 sm:flex-initial"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Aprovar Planejamento & Liberar Guia (R$ {caseItem.payment.amount.toFixed(2)})</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : userType === 'ADMIN' ? (
              /* Callout rápido para o Dr. Ricardo gravar ou subir o vídeo da avaliação */
              <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-cyan-950 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
                <div className="flex items-center space-x-3">
                  <div className="p-2.5 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 shrink-0">
                    <Video className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-white">
                      Enviar ou Gravar Vídeo da Avaliação 3D para o Dentista
                    </h4>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Suba um vídeo gravado ou grave a tela do software 3D direto pelo navegador para o cliente assistir na plataforma.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDeliverPlanningOpen(true)}
                  className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center space-x-1.5 transition-colors whitespace-nowrap cursor-pointer shrink-0"
                >
                  <Video className="w-4 h-4" />
                  <span>Adicionar Vídeo do Planejamento</span>
                </button>
              </div>
            ) : null}
            
            {/* Se ainda não foi entregue o planejamento: Exibir Painel de Inspeção dos Arquivos do Paciente Enviados */}
            {!hasDeliveredPlanningFiles && !isPaid ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden shadow-xs">
                {/* Cabeçalho do Painel de Arquivos */}
                <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white">
                  <div className="flex items-center space-x-3">
                    <div className="p-2.5 rounded-xl bg-cyan-50 border border-cyan-200 text-cyan-600">
                      <Scan className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center space-x-2">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight font-sans">
                          Arquivos Enviados pelo Dentista para Avaliação
                        </h3>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-sans font-semibold bg-amber-50 border border-amber-200 text-amber-800">
                          {caseItem.status === 'PLANNING' ? 'EM PLANEJAMENTO 3D' : 'AGUARDANDO PLANEJAMENTO'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 font-sans">
                        Paciente: <strong className="text-slate-800">{caseItem.patientName}</strong> • {caseItem.files.length} arquivo(s) disponível(is) para download e inspeção
                      </p>
                    </div>
                  </div>

                  {userType === 'ADMIN' && (
                    <div className="flex items-center space-x-2">
                      {caseItem.status === 'ANALYSIS' && onAcceptCase && (
                        <button
                          onClick={() => onAcceptCase(caseItem.id)}
                          className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-all shadow-xs flex items-center space-x-1.5 active:scale-95 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Receber & Iniciar Planejamento</span>
                        </button>
                      )}
                      <button
                        onClick={() => setIsDeliverPlanningOpen(true)}
                        className="px-3.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold text-xs transition-all shadow-xs flex items-center space-x-1.5 active:scale-95 cursor-pointer"
                        title="Enviar vídeo 3D, guia cirúrgica STL e relatório para o dentista"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Enviar Planejamento</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Banner Informativo */}
                <div className="mx-4 sm:mx-6 mt-4 p-3.5 rounded-xl bg-blue-50 border border-blue-200/80 flex items-start space-x-3">
                  <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-blue-900 space-y-1">
                    <p className="font-semibold text-blue-950 font-sans">
                      Arquivos Clínicos em Fase de Avaliação
                    </p>
                    <p className="text-blue-800/80 leading-relaxed text-[11px] font-sans">
                      Os arquivos clínicos brutos foram recebidos com sucesso. O vídeo explicativo do planejamento 3D, a guia cirúrgica sob medida e o relatório de perfurações serão disponibilizados aqui após o Dr. Ricardo concluir o planejamento técnico.
                    </p>
                  </div>
                </div>

                {/* Lista de Arquivos Enviados */}
                <div className="p-4 sm:p-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {caseItem.files.map((file) => {
                      const isPhoto = isClinicalPhotoFile(file);
                      const isClinicalVid = isClinicalVideoFile(file);
                      const isDicom = file.type === 'TOMOGRAPHY' || file.name.toLowerCase().endsWith('.dcm') || file.name.toLowerCase().includes('dcm') || file.name.toLowerCase().includes('tomo');
                      const isStl = file.type === 'SCAN_PRE' || file.type === 'SCAN_OPP' || file.name.toLowerCase().endsWith('.stl') || file.name.toLowerCase().endsWith('.ply');

                      let categoryLabel = 'Arquivo Clínico';
                      let badgeColor = 'text-slate-600 border-slate-200 bg-slate-50';
                      if (isPhoto) {
                        categoryLabel = 'Foto Clínica';
                        badgeColor = 'text-emerald-700 border-emerald-200 bg-emerald-50';
                      } else if (isClinicalVid) {
                        categoryLabel = 'Vídeo Clínico';
                        badgeColor = 'text-indigo-700 border-indigo-200 bg-indigo-50';
                      } else if (isDicom) {
                        categoryLabel = 'Tomografia Cone Beam (DICOM)';
                        badgeColor = 'text-blue-700 border-blue-200 bg-blue-50';
                      } else if (isStl) {
                        categoryLabel = 'Escaneamento Intraoral (STL)';
                        badgeColor = 'text-purple-700 border-purple-200 bg-purple-50';
                      } else if (file.type === 'BITE') {
                        categoryLabel = 'Registro Oclusal (Bite)';
                        badgeColor = 'text-amber-700 border-amber-200 bg-amber-50';
                      }

                      return (
                        <div
                          key={file.id}
                          className="p-4 rounded-xl bg-white border border-slate-200 hover:border-cyan-300 hover:shadow-xs transition-all flex items-center justify-between gap-3 group"
                        >
                          <div className="flex items-center space-x-3 min-w-0">
                            <div className={`p-3 rounded-xl shrink-0 ${
                              isPhoto
                                ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                                : isClinicalVid
                                ? 'bg-indigo-50 text-indigo-600 border border-indigo-200'
                                : isDicom 
                                ? 'bg-blue-50 text-blue-600 border border-blue-200' 
                                : isStl 
                                ? 'bg-purple-50 text-purple-600 border border-purple-200' 
                                : 'bg-cyan-50 text-cyan-600 border border-cyan-200'
                            }`}>
                              {isPhoto ? (
                                <ImageIcon className="w-5 h-5" />
                              ) : isClinicalVid ? (
                                <Video className="w-5 h-5" />
                              ) : isDicom ? (
                                <Scan className="w-5 h-5" />
                              ) : isStl ? (
                                <FileCode className="w-5 h-5" />
                              ) : (
                                <FileText className="w-5 h-5" />
                              )}
                            </div>

                            <div className="truncate">
                              <span className="text-xs font-mono font-medium text-slate-800 block truncate group-hover:text-cyan-700 transition-colors" title={file.name}>
                                {file.name}
                              </span>
                              <div className="flex items-center space-x-2 mt-1">
                                <span className={`text-[10px] px-2 py-0.5 rounded-full border font-sans font-medium ${badgeColor}`}>
                                  {categoryLabel}
                                </span>
                                <span className="text-[10px] text-slate-400 font-mono">
                                  {file.size}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0 flex items-center space-x-2">
                            <a
                              href={file.downloadUrl || '#'}
                              download={file.name}
                              onClick={(e) => {
                                if (!file.downloadUrl || file.downloadUrl === '#') {
                                  e.preventDefault();
                                  alert(`Iniciando download do arquivo clínico: ${file.name}`);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-cyan-50 hover:bg-cyan-600 hover:text-white border border-cyan-200 text-cyan-700 text-xs font-semibold transition-all flex items-center space-x-1.5 cursor-pointer"
                              title="Baixar este arquivo para inspeção"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Baixar</span>
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            {/* 📸 GALERIA DE FOTOS & VÍDEOS CLÍNICOS ENVIADOS PELO DENTISTA */}
            {hasClinicalMedia && (
              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center space-x-2.5">
                    <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600">
                      <Camera className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 font-sans">
                        Fotos &amp; Vídeos Clínicos do Paciente
                      </h3>
                      <p className="text-[11px] text-slate-500 font-sans">
                        Mídias anexadas pelo dentista solicitante para auxiliar na análise clínica
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    {clinicalPhotos.length > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {clinicalPhotos.length} {clinicalPhotos.length === 1 ? 'Foto' : 'Fotos'}
                      </span>
                    )}
                    {clinicalVideos.length > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {clinicalVideos.length} {clinicalVideos.length === 1 ? 'Vídeo' : 'Vídeos'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="p-4 sm:p-5 space-y-5">
                  {/* Grade de Fotos Clínicas */}
                  {clinicalPhotos.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center space-x-1.5 text-xs font-bold text-slate-700">
                        <ImageIcon className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Fotos Clínicas (clique para ampliar)</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {clinicalPhotos.map((photo, index) => {
                          const src = resolvedMediaUrls[photo.id] || photo.downloadUrl;
                          return (
                            <div
                              key={photo.id}
                              className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden group hover:border-emerald-400 hover:shadow-sm transition-all flex flex-col"
                            >
                              <button
                                type="button"
                                onClick={() => setLightboxPhotoIndex(index)}
                                className="relative h-32 sm:h-36 bg-slate-900 w-full overflow-hidden cursor-pointer block"
                                title={`Ampliar ${photo.name}`}
                              >
                                {src && src !== '#' ? (
                                  <img
                                    src={src}
                                    alt={photo.name}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                                    <ImageIcon className="w-8 h-8" />
                                  </div>
                                )}
                                <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 transition-colors flex items-center justify-center">
                                  <span className="opacity-0 group-hover:opacity-100 transition-opacity px-2.5 py-1 rounded-lg bg-white/95 text-slate-900 text-[11px] font-bold flex items-center space-x-1 shadow-sm">
                                    <Maximize2 className="w-3 h-3 text-emerald-600" />
                                    <span>Ampliar</span>
                                  </span>
                                </div>
                              </button>
                              <div className="px-2.5 py-2 flex items-center justify-between gap-2 bg-white border-t border-slate-100">
                                <div className="min-w-0">
                                  <p className="text-[11px] font-medium text-slate-800 truncate" title={photo.name}>
                                    {photo.name}
                                  </p>
                                  <span className="text-[10px] text-slate-400 font-mono">{photo.size}</span>
                                </div>
                                {src && src !== '#' && (
                                  <a
                                    href={src}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={photo.name}
                                    className="p-1.5 rounded-lg bg-slate-100 hover:bg-emerald-600 hover:text-white text-slate-600 transition-colors shrink-0"
                                    title="Baixar foto"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Grade de Vídeos Clínicos */}
                  {clinicalVideos.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center space-x-1.5 text-xs font-bold text-slate-700">
                        <Video className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Vídeos Clínicos</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {clinicalVideos.map((videoFile) => {
                          const src = resolvedMediaUrls[videoFile.id] || videoFile.downloadUrl;
                          return (
                            <div
                              key={videoFile.id}
                              className="rounded-xl border border-slate-200 bg-slate-950 overflow-hidden shadow-xs flex flex-col"
                            >
                              {src && src !== '#' ? (
                                <video
                                  src={src}
                                  controls
                                  playsInline
                                  preload="metadata"
                                  className="w-full aspect-video max-h-64 bg-black"
                                />
                              ) : (
                                <div className="w-full aspect-video max-h-64 flex items-center justify-center text-slate-400 bg-slate-900">
                                  <Video className="w-10 h-10" />
                                </div>
                              )}
                              <div className="px-3 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-slate-800 truncate" title={videoFile.name}>
                                    {videoFile.name}
                                  </p>
                                  <span className="text-[10px] text-slate-500 font-mono">
                                    Vídeo Clínico • {videoFile.size}
                                  </span>
                                </div>
                                {src && src !== '#' && (
                                  <a
                                    href={src}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={videoFile.name}
                                    className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-600 hover:text-white border border-indigo-200 text-indigo-700 text-[11px] font-semibold transition-colors flex items-center space-x-1 shrink-0"
                                    title="Baixar vídeo"
                                  >
                                    <Download className="w-3 h-3" />
                                    <span>Baixar</span>
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Grid com Informações Técnicas e Arquivos */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              
              {/* Coluna 1: Especificações Clínicas */}
              <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                <div className="flex items-center space-x-2 text-sm font-bold text-slate-900 border-b border-slate-100 pb-3 font-sans">
                  <Award className="w-4 h-4 text-cyan-600" />
                  <span>Especificações do Planejamento</span>
                </div>

                <div className="space-y-3 text-xs font-sans">
                  <div>
                    <span className="text-slate-500 block font-medium">Tipo de Guia Cirúrgica:</span>
                    <span className="font-semibold text-slate-800 text-sm mt-0.5 block">
                      {caseItem.surgicalGuideType.replace('_', ' ')}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 block font-medium">Sítios & Implantes Planejados:</span>
                    <div className="mt-1 space-y-1.5">
                      {caseItem.implantSites.map((site, i) => (
                        <div key={i} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                          <span className="font-sans text-cyan-700 font-bold bg-cyan-50 px-2 py-0.5 rounded-md border border-cyan-100">
                            Dente {site.toothNumber}
                          </span>
                          <span className="text-slate-700 font-medium">{site.implantBrand} ({site.implantDiameter}x{site.implantLength}mm)</span>
                          {site.boneDensity && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-600 font-medium">
                              {site.boneDensity}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="text-slate-500 block font-medium">Notas Clínicas do Dr. Ricardo:</span>
                    <p className="mt-1 p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 italic text-[11px] leading-relaxed whitespace-pre-line">
                      "{caseItem.notes || 'Sem observações adicionais.'}"
                    </p>
                  </div>
                </div>
              </div>

              {/* Coluna 2: Dados do Dentista & Prazos */}
              <div className="p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                <div className="flex items-center space-x-2 text-sm font-bold text-slate-900 border-b border-slate-100 pb-3 font-sans">
                  <User className="w-4 h-4 text-cyan-600" />
                  <span>Dentista Solicitante</span>
                </div>

                <div className="space-y-3 text-xs font-sans">
                  <div>
                    <span className="text-slate-500 block font-medium">Nome do Colega:</span>
                    <span className="font-bold text-slate-900 text-sm">{caseItem.dentistName}</span>
                    <span className="text-slate-500 block">{caseItem.dentistCro}</span>
                  </div>

                  <div className="flex items-center space-x-2 text-slate-700">
                    <Phone className="w-3.5 h-3.5 text-cyan-600" />
                    <span>{caseItem.dentistPhone}</span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Criado em:</span>
                      <span className="text-slate-800 font-medium">{new Date(caseItem.createdAt).toLocaleDateString('pt-BR')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Previsão Cirúrgica:</span>
                      <span className="text-cyan-700 font-semibold">{new Date(caseItem.dueDate).toLocaleDateString('pt-BR')}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-200">
                      <span className="text-slate-600 font-medium">Valor do Planejamento:</span>
                      <span className="font-bold text-slate-900 text-sm">R$ {caseItem.payment.amount.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Coluna 3: Arquivos & Gatekeeper Pay-to-Unlock */}
              <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 gap-2 flex-wrap sm:flex-nowrap">
                  <div className="flex items-center space-x-2 text-xs sm:text-sm font-bold text-slate-900 font-sans shrink-0">
                    <FileText className="w-4 h-4 text-cyan-600 shrink-0" />
                    <span>Repositório de Arquivos</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    {isPaid ? (
                      <span className="text-xs font-sans font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 flex items-center space-x-1 shrink-0">
                        <Unlock className="w-3 h-3 text-emerald-600" />
                        <span>Liberado</span>
                      </span>
                    ) : hasDeliveredPlanningFiles ? (
                      <span className="text-xs font-sans font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200 flex items-center space-x-1 shrink-0">
                        <Lock className="w-3 h-3 text-amber-600" />
                        <span>{userType === 'ADMIN' ? 'Aguardando Pagamento' : 'Aguardando PIX'}</span>
                      </span>
                    ) : (
                      <span className="text-xs font-sans font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200 flex items-center space-x-1 shrink-0">
                        <Clock className="w-3 h-3 text-blue-600" />
                        <span>{caseItem.status === 'PLANNING' ? 'Em Planejamento' : 'Em Análise'}</span>
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {caseItem.files.map((file) => {
                    // O arquivo só é bloqueado para o CLIENTE antes do pagamento; o ADMIN sempre pode baixar
                    const isFileLocked = userType === 'CLIENT' && !isPaid && file.isLocked;
                    const lowerName = file.name.toLowerCase();
                    const isPhoto = isClinicalPhotoFile(file);
                    const isClinicalVid = isClinicalVideoFile(file);
                    const isDicom = file.type === 'TOMOGRAPHY' || lowerName.endsWith('.dcm') || lowerName.includes('dicom') || lowerName.includes('tomo');
                    const isPdf = file.type === 'REPORT_PDF' || lowerName.endsWith('.pdf');
                    const isZip = lowerName.endsWith('.zip') || lowerName.endsWith('.rar') || lowerName.endsWith('.7z');
                    const isStl = file.type === 'GUIDE_STL' || file.type === 'SCAN_PRE' || file.type === 'SCAN_OPP' || lowerName.endsWith('.stl') || lowerName.endsWith('.ply');

                    let categoryLabel = 'Arquivo Clínico';
                    if (file.type === 'GUIDE_STL' || lowerName.includes('guia')) categoryLabel = 'Guia Cirúrgica (STL)';
                    else if (isPhoto) categoryLabel = 'Foto Clínica';
                    else if (isClinicalVid) categoryLabel = 'Vídeo Clínico';
                    else if (isPdf) categoryLabel = 'Relatório Cirúrgico (PDF)';
                    else if (isDicom) categoryLabel = 'Tomografia (DICOM)';
                    else if (isZip) categoryLabel = 'Arquivo Compactado (.ZIP)';
                    else if (isStl) categoryLabel = 'Modelo 3D (STL)';

                    return (
                      <div
                        key={file.id}
                        className={`p-3 rounded-xl border transition-all flex items-center justify-between ${
                          isFileLocked 
                            ? 'bg-slate-50 border-slate-200/80 opacity-80' 
                            : 'bg-slate-50/70 border-slate-200 hover:bg-white hover:border-cyan-300 hover:shadow-xs'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5 min-w-0">
                          <div className={`p-2 rounded-lg shrink-0 ${
                            isFileLocked 
                              ? 'bg-amber-50 text-amber-600 border border-amber-200' 
                              : isPhoto
                              ? 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                              : isClinicalVid
                              ? 'bg-indigo-50 text-indigo-600 border border-indigo-200'
                              : isDicom 
                              ? 'bg-blue-50 text-blue-600 border border-blue-200'
                              : isZip
                              ? 'bg-purple-50 text-purple-600 border border-purple-200'
                              : isPdf
                              ? 'bg-rose-50 text-rose-600 border border-rose-200'
                              : 'bg-cyan-50 text-cyan-600 border border-cyan-200'
                          }`}>
                            {isFileLocked ? (
                              <Lock className="w-4 h-4" />
                            ) : isPhoto ? (
                              <ImageIcon className="w-4 h-4 text-emerald-600" />
                            ) : isClinicalVid ? (
                              <Video className="w-4 h-4 text-indigo-600" />
                            ) : isDicom ? (
                              <Layers className="w-4 h-4 text-blue-600" />
                            ) : isZip ? (
                              <Archive className="w-4 h-4 text-purple-600" />
                            ) : isPdf ? (
                              <FileText className="w-4 h-4 text-rose-600" />
                            ) : (
                              <FileCode className="w-4 h-4 text-cyan-600" />
                            )}
                          </div>
                          <div className="truncate">
                            <span className="text-xs font-mono font-medium text-slate-800 block truncate" title={file.name}>
                              {file.name}
                            </span>
                            <div className="flex items-center space-x-1.5 mt-0.5">
                              <span className="text-[10px] text-slate-500 font-sans">
                                {file.size} • {categoryLabel}
                              </span>
                              {userType === 'ADMIN' && file.isLocked && !isPaid && (
                                <span className="text-[9px] font-sans px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200/80 font-medium">
                                  Bloqueado p/ Dentista
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div>
                          {isFileLocked ? (
                            <button
                              onClick={() => setIsPaymentOpen(true)}
                              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold transition-colors whitespace-nowrap shadow-xs cursor-pointer"
                            >
                              Pagar p/ Baixar
                            </button>
                          ) : (
                            <div className="flex items-center space-x-1.5">
                              <a
                                href={file.downloadUrl || '#'}
                                download={file.name}
                                onClick={(e) => {
                                  if (!file.downloadUrl || file.downloadUrl === '#') {
                                    e.preventDefault();
                                    alert(`Iniciando download seguro do arquivo: ${file.name}`);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg bg-cyan-50 hover:bg-cyan-600 hover:text-white border border-cyan-200 text-cyan-700 text-xs font-semibold transition-colors flex items-center space-x-1 whitespace-nowrap cursor-pointer"
                              >
                                <span>Baixar</span>
                                <Download className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Botão de Liberar Guia / Ações do Administrador */}
                {!hasDeliveredPlanningFiles && !isPaid ? (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-2.5">
                    <div className="flex items-center justify-center space-x-1.5 text-blue-700 text-xs font-sans font-semibold">
                      <Clock className="w-3.5 h-3.5 text-blue-600" />
                      <span>
                        {caseItem.status === 'PLANNING' ? 'Planejamento 3D em Andamento' : 'Em Análise Clínica'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed font-sans">
                      {userType === 'ADMIN'
                        ? 'Analise os arquivos do paciente acima. Você pode gravar/enviar o vídeo da avaliação 3D, a guia STL e o relatório final.'
                        : 'O vídeo da avaliação 3D, a guia cirúrgica e o relatório de perfurações serão disponibilizados assim que o Dr. Ricardo concluir o planejamento técnico.'}
                    </p>
                    {userType === 'ADMIN' && (
                      <div className="space-y-2 pt-1">
                        <button
                          onClick={() => setIsDeliverPlanningOpen(true)}
                          className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold text-xs transition-all shadow-xs flex items-center justify-center space-x-2 active:scale-95 cursor-pointer"
                        >
                          <Video className="w-4 h-4" />
                          <span>Enviar Vídeo 3D, Guia STL & Relatório</span>
                        </button>
                        {caseItem.status === 'ANALYSIS' && onAcceptCase && (
                          <button
                            onClick={() => onAcceptCase(caseItem.id)}
                            className="w-full py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-medium text-xs transition-all flex items-center justify-center space-x-1.5 active:scale-95 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Apenas Iniciar Planejamento</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : !isPaid ? (
                  userType === 'CLIENT' ? (
                    <button
                      onClick={() => setIsPaymentOpen(true)}
                      className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold text-xs transition-all shadow-sm hover:shadow-md flex items-center justify-center space-x-2 active:scale-95 cursor-pointer"
                    >
                      <Lock className="w-4 h-4" />
                      <span>Liberar Guia Cirúrgica (PIX)</span>
                    </button>
                  ) : (
                    <div className="p-3 sm:p-3.5 rounded-xl bg-slate-50 border border-amber-200 text-center space-y-2.5">
                      <div className="flex items-center justify-center gap-1.5 text-amber-800 text-xs font-sans font-semibold text-center flex-wrap">
                        <div className="flex items-center space-x-1.5 shrink-0">
                          <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>Planejamento Enviado</span>
                        </div>
                        <span className="hidden sm:inline text-amber-400">•</span>
                        <span className="text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0">
                          Aguardando Aprovação/PIX
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed font-sans">
                        O dentista foi notificado. Caso precise atualizar o vídeo 3D, arquivos STL ou PDF do planejamento, clique abaixo:
                      </p>
                      <button
                        onClick={() => setIsDeliverPlanningOpen(true)}
                        className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold text-xs transition-all shadow-xs flex items-center justify-center space-x-2 active:scale-95 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        <span>Atualizar Vídeo 3D / Guia STL & Relatório</span>
                      </button>
                    </div>
                  )
                ) : (
                  userType === 'ADMIN' ? (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
                      <div className="flex items-center justify-center space-x-1.5 text-emerald-800 text-xs font-sans font-semibold">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        <span>Caso Aprovado & Pago pelo Dentista</span>
                      </div>
                      <button
                        onClick={() => setIsDeliverPlanningOpen(true)}
                        className="w-full py-2 px-3 rounded-xl bg-white hover:bg-cyan-50 border border-slate-200 hover:border-cyan-200 text-cyan-700 text-xs font-medium transition-all flex items-center justify-center space-x-1.5 cursor-pointer shadow-xs"
                      >
                        <UploadCloud className="w-3.5 h-3.5" />
                        <span>Adicionar Vídeo ou Arquivo Complementar</span>
                      </button>
                    </div>
                  ) : null
                )}
              </div>
            </div>
          </div>

          {/* Rodapé Fixo de Navegação com Botão Voltar */}
          <div className="p-3 sm:p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 hover:text-slate-900 font-bold text-xs transition-all shadow-xs flex items-center space-x-2 active:scale-95 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 text-cyan-700" />
              <span>Voltar para Lista de Casos</span>
            </button>

            <span className="text-[11px] text-slate-400 font-mono hidden sm:inline">
              Pressione ESC ou clique fora para fechar
            </span>
          </div>
        </div>
      </div>

      {/* Modal de Envio de Planejamento CAD/CAM & Vídeo 3D (Dr. Ricardo -> Dentista) */}
      <DeliverPlanningModal
        isOpen={isDeliverPlanningOpen}
        onClose={() => setIsDeliverPlanningOpen(false)}
        caseItem={caseItem}
        onDeliverPlanning={onDeliverPlanning}
      />

      {/* Modal de Pagamento PIX */}
      <PaymentModal
        isOpen={isPaymentOpen}
        onClose={() => setIsPaymentOpen(false)}
        caseItem={caseItem}
        onPaymentSuccess={onPaymentSuccess}
      />

      {/* Lightbox para Ampliar Fotos Clínicas */}
      {lightboxPhotoIndex !== null && clinicalPhotos[lightboxPhotoIndex] && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-4 sm:p-8"
          onClick={() => setLightboxPhotoIndex(null)}
        >
          <div
            className="w-full max-w-5xl flex items-center justify-between text-white mb-3 gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">
                {clinicalPhotos[lightboxPhotoIndex].name}
              </p>
              <p className="text-[11px] text-slate-300 font-mono">
                Foto {lightboxPhotoIndex + 1} de {clinicalPhotos.length} • {clinicalPhotos[lightboxPhotoIndex].size}
              </p>
            </div>
            <div className="flex items-center space-x-2 shrink-0">
              <a
                href={resolvedMediaUrls[clinicalPhotos[lightboxPhotoIndex].id] || clinicalPhotos[lightboxPhotoIndex].downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={clinicalPhotos[lightboxPhotoIndex].name}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white flex items-center space-x-1.5 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar</span>
              </a>
              <button
                type="button"
                onClick={() => setLightboxPhotoIndex(null)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                title="Fechar visualização"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="relative w-full max-w-5xl flex-1 min-h-0 flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {clinicalPhotos.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightboxPhotoIndex((prev) =>
                    prev === null ? 0 : (prev - 1 + clinicalPhotos.length) % clinicalPhotos.length
                  )
                }
                className="absolute left-2 sm:left-4 p-2.5 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white border border-white/20 transition-colors cursor-pointer z-10"
                title="Foto anterior"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <img
              src={resolvedMediaUrls[clinicalPhotos[lightboxPhotoIndex].id] || clinicalPhotos[lightboxPhotoIndex].downloadUrl}
              alt={clinicalPhotos[lightboxPhotoIndex].name}
              className="max-w-full max-h-[78vh] rounded-2xl object-contain shadow-2xl border border-white/10 bg-black"
            />

            {clinicalPhotos.length > 1 && (
              <button
                type="button"
                onClick={() =>
                  setLightboxPhotoIndex((prev) =>
                    prev === null ? 0 : (prev + 1) % clinicalPhotos.length
                  )
                }
                className="absolute right-2 sm:right-4 p-2.5 rounded-full bg-slate-900/75 hover:bg-slate-900 text-white border border-white/20 transition-colors cursor-pointer z-10"
                title="Próxima foto"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
