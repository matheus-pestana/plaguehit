import { Ionicons } from "@expo/vector-icons";
import { limitToLast, onValue, query, ref, update } from "firebase/database";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { database } from "../services/firebaseConfig";

interface AnaliseFirebase {
  classe?: string;
  diagnostico?: string;
  status?: string;
  tipo?: string | null;
  sem_diagnostico?: boolean;
  alerta_app?: string | null;
  motivo_rejeicao?: string | null;
  confianca?: number | string;
  device_id?: string;
  imagem_url?: string | null;
  probabilidades?: Record<string, number>;
  timestamp?: string;
}

function formatarTimestamp(ts?: string): string {
  if (!ts) return "Data indisponível";
  if (ts.includes("/") && ts.includes(":")) return ts;
  if (ts.length < 15) return ts;
  const ano = ts.slice(0, 4);
  const mes = ts.slice(4, 6);
  const dia = ts.slice(6, 8);
  const hora = ts.slice(9, 11);
  const min = ts.slice(11, 13);
  const seg = ts.slice(13, 15);
  return `${dia}/${mes}/${ano} ${hora}:${min}:${seg}`;
}

function formatarNomeTipo(tipo?: string | null): string {
  if (!tipo || tipo === "nenhum" || tipo === "nao_aplicavel" || tipo === "fora_do_contexto") {
    return "Nenhum";
  }
  const mapaNomes: Record<string, string> = {
    saudavel: "Saudável",
    mancha_angular: "Mancha Angular",
    ferrugem: "Ferrugem",
  };
  const chave = tipo
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return mapaNomes[chave] || tipo.replace(/_/g, " ");
}

function formatarConfianca(confianca?: number | string, foraContexto?: boolean): string {
  if (foraContexto) return "Sem diagnóstico";
  if (typeof confianca === "number") return `${confianca}%`;
  if (typeof confianca === "string" && confianca.trim()) return confianca;
  return "0%";
}

export default function Dashboard({ navigation }: any) {
  const colorScheme = useColorScheme() ?? "light";
  const theme = Colors[colorScheme];
  const styles = createStyles(theme);

  const [analise, setAnalise] = useState<AnaliseFirebase | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);

  // Estados para a Câmera ao Vivo e Captura Remota
  const [cameraModalVisible, setCameraModalVisible] = useState(false);
  const [liveFrame, setLiveFrame] = useState<string | null>(null);
  const [capturando, setCapturando] = useState(false);

  // 1. Escuta o último diagnóstico salvo
  useEffect(() => {
    const ultimosDiagnosticosQuery = query(
      ref(database, "diagnosticos/rasp_pi_3b"),
      limitToLast(1)
    );

    const unsubscribe = onValue(ultimosDiagnosticosQuery, (snapshot) => {
      const data = snapshot.val();
      if (data) {
        const listaRegistros = Object.values(data) as AnaliseFirebase[];
        setAnalise(listaRegistros[0]);
      } else {
        setAnalise(null);
      }
      setLoading(false);
      setCapturando(false);
    });

    return () => unsubscribe();
  }, []);

  // 2. Controla o streaming da câmera apenas enquanto o modal estiver aberto
  useEffect(() => {
    const comandoRef = ref(database, "comandos/rasp_pi_3b");
    const previewRef = ref(database, "preview_camera/rasp_pi_3b");

    if (cameraModalVisible) {
      update(comandoRef, { streaming: true, capturar_agora: false });

      const unsubscribePreview = onValue(previewRef, (snapshot) => {
        const data = snapshot.val();
        if (data?.frame_base64) {
          setLiveFrame(`data:image/jpeg;base64,${data.frame_base64}`);
        }
      });

      return () => {
        unsubscribePreview();
        update(comandoRef, { streaming: false });
        setLiveFrame(null);
      };
    }
  }, [cameraModalVisible]);

  // 3. Envia comando para o Raspberry tirar a foto definitiva e rodar a IA
  const handleDispararCaptura = async () => {
    setCapturando(true);
    const comandoRef = ref(database, "comandos/rasp_pi_3b");
    await update(comandoRef, {
      capturar_agora: true,
      streaming: false,
    });
    setCameraModalVisible(false);
  };

  const statusNormalizado = (analise?.status || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  const isForaContexto =
    statusNormalizado === "fora_do_contexto" ||
    Boolean(analise?.sem_diagnostico) ||
    (analise?.classe || "").toLowerCase().includes("fora do contexto");

  const isSaudavel =
    !isForaContexto &&
    (statusNormalizado.includes("saudavel") ||
      (analise?.classe || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .includes("saudavel"));

  const tituloPrincipal = isForaContexto
    ? "Fora do contexto"
    : isSaudavel
    ? "Saudável"
    : "Sintomas";

  const subtituloTipo =
    !isForaContexto && !isSaudavel
      ? formatarNomeTipo(analise?.tipo || analise?.classe)
      : null;

  const mensagemAlerta =
    analise?.alerta_app ||
    analise?.diagnostico ||
    "A imagem capturada não faz parte do contexto do aplicativo (folha de feijão). Não há diagnóstico disponível.";

  return (
    <SafeAreaView style={styles.container}>
      <Image
        source={require("../assets/images/circuit1.png")}
        style={styles.circuitBackground}
      />

      <View style={styles.header}>
        <Text style={styles.title}>PlagueHit</Text>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <TouchableOpacity
            onPress={() => navigation.navigate("History")}
            style={{ marginRight: 15 }}
          >
            <Ionicons name="time-outline" size={26} color={theme.tint} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => navigation.navigate("Chat")}
            style={{ marginRight: 15 }}
          >
            <Ionicons name="chatbubbles-outline" size={26} color={theme.tint} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => navigation.navigate("Profile")}
            style={{ marginRight: 15 }}
          >
            <Ionicons name="person-circle-outline" size={28} color={theme.tint} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.centralContainer}>
          <Image
            source={require("../assets/images/chip.png")}
            style={styles.chipIcon}
          />

          {/* BOTÃO PARA ABRIR A CÂMERA DO RASPBERRY PI */}
          <TouchableOpacity
            style={styles.cameraTriggerButton}
            onPress={() => setCameraModalVisible(true)}
            disabled={capturando}
          >
            {capturando ? (
              <>
                <ActivityIndicator size="small" color={theme.background} />
                <Text style={styles.cameraTriggerText}>PROCESSANDO CAPTURA...</Text>
              </>
            ) : (
              <>
                <Ionicons name="camera" size={22} color={theme.background} />
                <Text style={styles.cameraTriggerText}>ABRIR CÂMERA / CAPTURAR</Text>
              </>
            )}
          </TouchableOpacity>

          <View style={styles.statusContainer}>
            <Text style={styles.statusTitle}>ANÁLISE EM TEMPO REAL</Text>

            {loading ? (
              <ActivityIndicator size="large" color={theme.tint} />
            ) : analise ? (
              <View style={styles.resultDetails}>
                <Ionicons
                  name={
                    isForaContexto
                      ? "warning-outline"
                      : isSaudavel
                      ? "checkmark-done-circle"
                      : "alert-circle"
                  }
                  size={60}
                  color={
                    isForaContexto
                      ? "#F59E0B"
                      : isSaudavel
                      ? theme.statusIcon
                      : theme.danger
                  }
                />

                <Text style={styles.diagnosisName}>{tituloPrincipal}</Text>

                {isForaContexto ? (
                  <View style={styles.alertBox}>
                    <Text style={styles.alertBoxTitle}>SEM DIAGNÓSTICO</Text>
                    <Text style={styles.alertBoxText}>{mensagemAlerta}</Text>
                  </View>
                ) : (
                  subtituloTipo && (
                    <View style={styles.symptomBadge}>
                      <Text style={styles.symptomBadgeText}>
                        Tipo: {subtituloTipo}
                      </Text>
                    </View>
                  )
                )}

                <View style={styles.dataGrid}>
                  <View style={styles.dataItem}>
                    <Text style={styles.label}>Diagnóstico</Text>
                    <Text style={styles.value}>
                      {isForaContexto
                        ? "Sem diagnóstico"
                        : isSaudavel
                        ? "Saudável"
                        : `Sintomas (${subtituloTipo})`}
                    </Text>
                  </View>

                  <View style={styles.dataItem}>
                    <Text style={styles.label}>Confiança</Text>
                    <Text style={styles.value}>
                      {formatarConfianca(analise.confianca, isForaContexto)}
                    </Text>
                  </View>

                  <View style={styles.dataItem}>
                    <Text style={styles.label}>Data/Hora</Text>
                    <Text style={styles.value}>
                      {formatarTimestamp(analise.timestamp)}
                    </Text>
                  </View>

                  {!isForaContexto && analise.probabilidades && (
                    <View style={styles.probabilidadesBox}>
                      <Text style={styles.probabilidadesTitle}>
                        DETALHAMENTO POR CLASSE
                      </Text>
                      {Object.entries(analise.probabilidades)
                        .sort(([, a], [, b]) => b - a)
                        .map(([classeKey, valor]) => (
                          <View key={classeKey} style={styles.probRow}>
                            <Text style={styles.label}>
                              {formatarNomeTipo(classeKey)}
                            </Text>
                            <Text style={styles.value}>{valor}%</Text>
                          </View>
                        ))}
                    </View>
                  )}
                </View>

                {!isForaContexto && analise.imagem_url && (
                  <TouchableOpacity
                    style={styles.viewImageButton}
                    onPress={() => setModalVisible(true)}
                  >
                    <Ionicons name="image-outline" size={20} color={theme.background} />
                    <Text style={styles.viewImageText}>VER IMAGEM</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <Text style={styles.noDataText}>Nenhum dado recebido</Text>
            )}
          </View>
        </View>

        {/* MODAL 1: IMAGEM JÁ SALVA NO S3 */}
        <Modal
          animationType="fade"
          transparent={true}
          visible={modalVisible}
          onRequestClose={() => setModalVisible(false)}
        >
          <Pressable
            style={styles.modalOverlay}
            onPress={() => setModalVisible(false)}
          >
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Captura da Análise</Text>
                <TouchableOpacity onPress={() => setModalVisible(false)}>
                  <Ionicons name="close" size={28} color={theme.text} />
                </TouchableOpacity>
              </View>

              {analise?.imagem_url ? (
                <Image
                  source={{ uri: analise.imagem_url }}
                  style={styles.analyzedImage}
                  resizeMode="contain"
                />
              ) : (
                <ActivityIndicator color={theme.tint} />
              )}

              <Text style={styles.imageTimestamp}>Sincronizado via AWS S3</Text>
            </View>
          </Pressable>
        </Modal>

        {/* MODAL 2: PREVIEW AO VIVO DA CÂMERA DO RASPBERRY PI */}
        <Modal
          animationType="slide"
          transparent={true}
          visible={cameraModalVisible}
          onRequestClose={() => setCameraModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <View style={styles.liveDot} />
                  <Text style={styles.modalTitle}>Câmera - rasp_pi_3b</Text>
                </View>
                <TouchableOpacity onPress={() => setCameraModalVisible(false)}>
                  <Ionicons name="close" size={28} color={theme.text} />
                </TouchableOpacity>
              </View>

              {liveFrame ? (
                <Image
                  source={{ uri: liveFrame }}
                  style={styles.analyzedImage}
                  resizeMode="contain"
                />
              ) : (
                <View
                  style={[
                    styles.analyzedImage,
                    { justifyContent: "center", alignItems: "center" },
                  ]}
                >
                  <ActivityIndicator size="large" color={theme.tint} />
                  <Text
                    style={{
                      color: theme.textSecondary,
                      marginTop: 12,
                      fontSize: 12,
                      textAlign: "center",
                      paddingHorizontal: 16,
                    }}
                  >
                    Aguardando sinal da câmera do Raspberry Pi...
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={styles.captureNowButton}
                onPress={handleDispararCaptura}
              >
                <Ionicons name="aperture-outline" size={22} color={theme.background} />
                <Text style={styles.captureNowText}>FAZER CAPTURA E ANALISAR</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        <View style={styles.footerInfo}>
          <Text style={styles.footerText}>Status do Sistema: Operacional</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (theme: typeof Colors.light) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.background },
    scrollContent: { paddingBottom: 40 },
    circuitBackground: {
      position: "absolute",
      top: 0,
      width: "100%",
      height: 150,
      opacity: 0.1,
    },
    header: {
      flexDirection: "row",
      justifyContent: "space-between",
      padding: 25,
      paddingTop: 50,
    },
    title: {
      fontSize: 28,
      fontWeight: "900",
      color: theme.tint,
      letterSpacing: 2,
    },
    centralContainer: { alignItems: "center", marginTop: 10 },
    chipIcon: { width: 60, height: 60, marginBottom: 15 },
    cameraTriggerButton: {
      flexDirection: "row",
      backgroundColor: theme.tint,
      width: "90%",
      paddingVertical: 15,
      borderRadius: 16,
      marginBottom: 20,
      alignItems: "center",
      justifyContent: "center",
    },
    cameraTriggerText: {
      color: theme.background,
      fontWeight: "900",
      fontSize: 14,
      marginLeft: 10,
      letterSpacing: 1,
    },
    statusContainer: {
      backgroundColor: theme.card,
      width: "90%",
      padding: 25,
      borderRadius: 30,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: "center",
    },
    statusTitle: {
      color: theme.textSecondary,
      fontSize: 10,
      fontWeight: "bold",
      letterSpacing: 3,
      marginBottom: 20,
    },
    resultDetails: { alignItems: "center", width: "100%" },
    diagnosisName: {
      color: theme.text,
      fontSize: 24,
      fontWeight: "bold",
      marginTop: 10,
      textAlign: "center",
    },
    alertBox: {
      marginTop: 12,
      width: "100%",
      padding: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: "#F59E0B",
      backgroundColor: "rgba(245, 158, 11, 0.08)",
    },
    alertBoxTitle: {
      color: "#F59E0B",
      fontSize: 11,
      fontWeight: "900",
      letterSpacing: 1.5,
      marginBottom: 6,
      textAlign: "center",
    },
    alertBoxText: {
      color: theme.text,
      fontSize: 13,
      lineHeight: 19,
      textAlign: "center",
    },
    symptomBadge: {
      marginTop: 8,
      paddingVertical: 6,
      paddingHorizontal: 14,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.danger,
    },
    symptomBadgeText: {
      color: theme.danger,
      fontSize: 13,
      fontWeight: "bold",
    },
    dataGrid: {
      width: "100%",
      marginTop: 25,
      borderTopWidth: 1,
      borderTopColor: theme.divider,
    },
    dataItem: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: 12,
    },
    probabilidadesBox: {
      borderTopWidth: 1,
      borderTopColor: theme.divider,
      paddingTop: 12,
      marginTop: 4,
    },
    probabilidadesTitle: {
      color: theme.textSecondary,
      fontSize: 10,
      fontWeight: "bold",
      letterSpacing: 2,
      marginBottom: 8,
    },
    probRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: 6,
    },
    label: { color: theme.textSecondary, fontSize: 13 },
    value: { color: theme.textSecondary, fontSize: 13 },
    viewImageButton: {
      flexDirection: "row",
      backgroundColor: theme.tint,
      paddingVertical: 12,
      paddingHorizontal: 25,
      borderRadius: 12,
      marginTop: 25,
      alignItems: "center",
    },
    viewImageText: {
      color: theme.background,
      fontWeight: "900",
      fontSize: 14,
      marginLeft: 10,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.9)",
      justifyContent: "center",
      alignItems: "center",
    },
    modalContent: {
      width: "90%",
      backgroundColor: theme.card,
      borderRadius: 20,
      padding: 20,
      alignItems: "center",
      borderWidth: 1,
      borderColor: theme.border,
    },
    modalHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      width: "100%",
      marginBottom: 20,
    },
    modalTitle: {
      color: theme.tint,
      fontSize: 16,
      fontWeight: "bold",
    },
    liveDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: "#FF3B30",
      marginRight: 8,
    },
    analyzedImage: {
      width: "100%",
      height: 300,
      borderRadius: 10,
      backgroundColor: "#000",
    },
    imageTimestamp: {
      color: theme.textSecondary,
      fontSize: 11,
      marginTop: 15,
    },
    captureNowButton: {
      flexDirection: "row",
      backgroundColor: theme.tint,
      width: "100%",
      paddingVertical: 14,
      borderRadius: 12,
      marginTop: 20,
      alignItems: "center",
      justifyContent: "center",
    },
    captureNowText: {
      color: theme.background,
      fontWeight: "900",
      fontSize: 14,
      marginLeft: 10,
    },
    noDataText: { color: theme.textSecondary },
    footerInfo: { marginTop: 30, alignItems: "center" },
    footerText: { color: theme.textSecondary, fontSize: 10, fontWeight: "bold" },
  });