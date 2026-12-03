import { Ionicons } from "@expo/vector-icons";
import { onValue, push, ref } from "firebase/database";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { auth, database } from "../services/firebaseConfig";

interface Message {
  id: string;
  text: string;
  sender: "user" | "bot";
  timestamp: number;
}

const PREFERRED_CHAT_MODELS = [
  "llama-3.1-8b-instant",
  "gemma2-9b-it",
  "llama3-8b-8192",
  "llama-3.3-70b-versatile",
  "llama3-70b-8192",
  "qwen/qwen3-32b",
  "qwen-qwq-32b",
];

const NON_CHAT_KEYWORDS = [
  "whisper",
  "orpheus",
  "tts",
  "audio",
  "speech",
  "playai",
  "guard",
  "moderation",
  "embedding",
];

function isLikelyChatModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return !NON_CHAT_KEYWORDS.some((keyword) => lower.includes(keyword));
}

function formatCleanBotText(rawText: string): string {
  return rawText
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]{3,}\s*$/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function resolveGroqModels(apiKey: string): Promise<string[]> {
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!res.ok) {
      return ["llama-3.1-8b-instant"];
    }

    const json = await res.json();
    const availableIds: string[] = Array.isArray(json?.data)
      ? json.data
          .map((m: any) => (typeof m?.id === "string" ? m.id : ""))
          .filter((id: string) => Boolean(id) && isLikelyChatModel(id))
      : [];

    if (availableIds.length === 0) {
      return ["llama-3.1-8b-instant"];
    }

    const ordered: string[] = [];
    for (const preferred of PREFERRED_CHAT_MODELS) {
      if (availableIds.includes(preferred)) {
        ordered.push(preferred);
      }
    }
    for (const id of availableIds) {
      if (!ordered.includes(id)) {
        ordered.push(id);
      }
    }

    return ordered;
  } catch {
    return ["llama-3.1-8b-instant"];
  }
}

export default function Chat({ navigation }: any) {
  const colorScheme = useColorScheme() ?? "light";
  const theme = Colors[colorScheme];
  const styles = createStyles(theme);

  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState("");
  const [loading, setLoading] = useState(false);
  const [contextoAnalises, setContextoAnalises] = useState<string>("");
  const [modelCandidates, setModelCandidates] = useState<string[]>([]);
  const flatListRef = useRef<FlatList>(null);

  const user = auth.currentUser;
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!user) return;

    // 1. CARREGAR HISTÓRICO DE MENSAGENS DO USUÁRIO
    const chatRef = ref(database, `chats/${user.uid}`);
    const unsubscribeChat = onValue(chatRef, (snapshot) => {
      const data = snapshot.val();
      if (data) {
        const loadedMessages: Message[] = Object.keys(data)
          .map((key) => ({
            id: key,
            ...data[key],
          }))
          .sort((a, b) => a.timestamp - b.timestamp);

        setMessages(loadedMessages);
      } else {
        const initialMessage = {
          text: "Olá! Sou o assistente do PlagueHit. Analiso suas plantações e estou pronto para tirar suas dúvidas. Como posso ajudar hoje?",
          sender: "bot",
          timestamp: Date.now(),
        };
        push(chatRef, initialMessage);
      }
    });

    // 2. CARREGAR CONTEXTO DAS ÚLTIMAS ANÁLISES (Técnica RAG)
    const historicoRef = ref(database, "historico_analises");
    const unsubscribeHist = onValue(historicoRef, (snapshot) => {
      const data = snapshot.val();
      if (data) {
        const ultimasAnalises = Object.values(data).slice(-3);
        setContextoAnalises(JSON.stringify(ultimasAnalises));
      } else {
        setContextoAnalises("");
      }
    });

    return () => {
      unsubscribeChat();
      unsubscribeHist();
    };
  }, [user]);

  const sendMessage = async () => {
    const trimmedText = inputText.trim();
    if (!trimmedText || !user || loading) return;

    const userMessage = {
      text: trimmedText,
      sender: "user",
      timestamp: Date.now(),
    };

    const chatRef = ref(database, `chats/${user.uid}`);
    await push(chatRef, userMessage);

    setInputText("");
    setLoading(true);

    try {
      const apiKey = process.env.EXPO_PUBLIC_AI_API_KEY?.trim();
      if (!apiKey) {
        throw new Error(
          "EXPO_PUBLIC_AI_API_KEY não encontrada. Verifique o .env e reinicie com npx expo start --clear."
        );
      }

      const candidates =
        modelCandidates.length > 0 ? modelCandidates : await resolveGroqModels(apiKey);
      if (modelCandidates.length === 0) {
        setModelCandidates(candidates);
      }

      const history = messages.slice(-6).map((msg) => ({
        role: msg.sender === "user" ? "user" : "assistant",
        content: msg.text,
      }));

      const systemInstruction = `Você é um assistente virtual especialista em agricultura e monitoramento de pragas, integrado ao aplicativo PlagueHit.
Regras de formatação obrigatórias:
- Escreva apenas em texto simples, sem Markdown (não use **, *, #, ---, crases ou tabelas).
- Separe os tópicos em linhas distintas usando "• " no início de cada ponto.
- Seja direto, claro e objetivo (no máximo 5 pontos curtos).

INFORMAÇÃO DE CONTEXTO: Análises recentes registradas no sistema (JSON):
${contextoAnalises || "Nenhuma análise recente registrada no sistema."}
Explique a saúde das plantas ou o motivo de sintomas/diagnósticos com base nesses dados e nas causas comuns no campo.`;

      const apiMessages = [
        { role: "system", content: systemInstruction },
        ...history,
        { role: "user", content: userMessage.text },
      ];

      let botResponseText = "";
      let lastError: Error | null = null;

      for (const modelToUse of candidates) {
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: modelToUse,
            messages: apiMessages,
            temperature: 0.6,
            max_tokens: 450,
          }),
        });

        if (response.ok) {
          const data = await response.json();
          const rawContent =
            data?.choices?.[0]?.message?.content?.trim() ||
            "Não consegui gerar uma resposta no momento.";
          botResponseText = formatCleanBotText(rawContent);
          setModelCandidates([modelToUse, ...candidates.filter((m) => m !== modelToUse)]);
          lastError = null;
          break;
        }

        const errorBody = await response.text();
        console.error("Groq API Error:", { status: response.status, model: modelToUse, body: errorBody });
        lastError = new Error(`Falha na API (${response.status}): ${errorBody}`);

        if (response.status === 429 || response.status === 400 || response.status === 404) {
          continue;
        }
        break;
      }

      if (lastError && !botResponseText) {
        throw lastError;
      }

      const botMessage = {
        text: botResponseText,
        sender: "bot",
        timestamp: Date.now(),
      };
      await push(chatRef, botMessage);
    } catch (error: any) {
      console.error("Erro no Chatbot:", error);
      const detalheErro = error?.message ? `\n(${error.message})` : "";
      const errorMessage = {
        text: `Desculpe, tive um problema ao consultar a IA.${detalheErro}`,
        sender: "bot",
        timestamp: Date.now(),
      };
      await push(chatRef, errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const renderMessage = ({ item }: { item: Message }) => {
    const isUser = item.sender === "user";
    const displayText = isUser ? item.text : formatCleanBotText(item.text);
    const lines = displayText.split("\n").filter((line) => line.trim().length > 0);

    return (
      <View style={[styles.messageBubble, isUser ? styles.userBubble : styles.botBubble]}>
        {lines.map((line, idx) => {
          const isBullet = line.trim().startsWith("•");
          return (
            <Text
              key={`${item.id}-${idx}`}
              style={[
                styles.messageText,
                isUser ? styles.userText : styles.botText,
                isBullet && styles.bulletLine,
                idx < lines.length - 1 && styles.lineSpacing,
              ]}
            >
              {line.trim()}
            </Text>
          );
        })}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={26} color={theme.tint} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>ASSISTENTE IA</Text>
        <View style={{ width: 26 }} />
      </View>

      <KeyboardAvoidingView
        style={styles.chatContainer}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.listContainer}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
        />

        {loading && (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="small" color={theme.tint} />
            <Text style={styles.loadingText}>Processando...</Text>
          </View>
        )}

        <View
          style={[
            styles.inputContainer,
            { paddingBottom: Platform.OS === "android" ? Math.max(insets.bottom + 15, 15) : 25 },
          ]}
        >
          <TextInput
            style={styles.input}
            placeholder="Digite sua dúvida..."
            placeholderTextColor={theme.textSecondary}
            value={inputText}
            onChangeText={setInputText}
            multiline
          />
          <TouchableOpacity style={styles.sendButton} onPress={sendMessage} disabled={loading}>
            <Ionicons name="send" size={20} color={theme.buttonText} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (theme: typeof Colors.light) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: theme.background },
    header: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingHorizontal: 25,
      paddingTop: 50,
      paddingBottom: 15,
      borderBottomWidth: 1,
      borderColor: theme.border,
    },
    backButton: { padding: 5 },
    headerTitle: { fontSize: 18, fontWeight: "900", color: theme.tint, letterSpacing: 2 },
    chatContainer: { flex: 1 },
    listContainer: { padding: 20, flexGrow: 1, justifyContent: "flex-end" },
    messageBubble: { maxWidth: "82%", padding: 15, borderRadius: 20, marginBottom: 15 },
    userBubble: {
      alignSelf: "flex-end",
      backgroundColor: theme.buttonBackground,
      borderBottomRightRadius: 5,
    },
    botBubble: {
      alignSelf: "flex-start",
      backgroundColor: theme.card,
      borderWidth: 1,
      borderColor: theme.border,
      borderBottomLeftRadius: 5,
    },
    messageText: { fontSize: 15, lineHeight: 22 },
    bulletLine: { paddingLeft: 4 },
    lineSpacing: { marginBottom: 6 },
    userText: { color: theme.buttonText, fontWeight: "600" },
    botText: { color: theme.text },
    inputContainer: {
      flexDirection: "row",
      padding: 15,
      borderTopWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.card,
      alignItems: "center",
    },
    input: {
      flex: 1,
      backgroundColor: theme.background,
      color: theme.text,
      borderRadius: 20,
      paddingHorizontal: 20,
      paddingTop: 12,
      paddingBottom: 12,
      maxHeight: 100,
      borderWidth: 1,
      borderColor: theme.border,
    },
    sendButton: {
      backgroundColor: theme.buttonBackground,
      width: 45,
      height: 45,
      borderRadius: 25,
      justifyContent: "center",
      alignItems: "center",
      marginLeft: 10,
      borderWidth: theme.buttonBackground === "#1A1A1A" ? 1 : 0,
      borderColor: theme.border,
    },
    loadingContainer: { flexDirection: "row", alignItems: "center", paddingHorizontal: 25, paddingBottom: 10 },
    loadingText: { color: theme.textSecondary, fontSize: 12, marginLeft: 10, fontStyle: "italic" },
  });