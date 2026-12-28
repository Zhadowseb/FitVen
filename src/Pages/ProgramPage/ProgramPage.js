import {
  ActivityIndicator,
  Alert,
  View,
  TouchableOpacity,
  useColorScheme,
} from 'react-native';
import { useState } from "react";
import { useSQLiteContext } from "expo-sqlite";
import { useNavigation } from "@react-navigation/native";

import ProgramList from './Components/ProgramList/ProgramList';
import AddProgram from './Components/AddProgram/AddProgram';
import { formatDate } from '../../Utils/dateUtils';
import { programService, programTransferService } from "../../Services";
import { Colors } from "../../Resources/GlobalStyling/colors";
import Plus from "../../Resources/Icons/UI-icons/Plus";
import PlusCircled from "../../Resources/Icons/UI-icons/PlusCircled";
import ArrowDown from "../../Resources/Icons/UI-icons/ArrowDown";
import Sparkle from "../../Resources/Icons/UI-icons/Sparkle";

import {
  ThemedView,
  ThemedText,
  ThemedBottomSheet,
  ThemedHeader,
  ThemedTitle,
} from "../../Resources/ThemedComponents";

import styles from './ProgramPageStyle';
import { useTranslation } from "@localization";


export default function App() {
  const { t } = useTranslation();
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const primaryTextColor = theme.primaryText ?? theme.primary;

  const [addProgram_Visible, set_addProgram_Visible] = useState(false);
  const [refreshKey, set_refreshKey] = useState(0);
  const [optionsBottomSheetVisible, setOptionsBottomSheetVisible] = useState(false);
  const [isImportingProgram, setIsImportingProgram] = useState(false);

  const refresh = () => {
      set_refreshKey(prev => prev + 1);
  }

  //Add in a new program
  const handleAdd = async (data) => {
    try {
      await programService.createProgram(db, {
        programName: data.program_name,
        startDate: formatDate(data.start_date),
        status: data.status,
      });

      set_addProgram_Visible(false);
      refresh();
    } catch (error) {
      console.error(error);
    }
  };

  const handleImportProgram = async () => {
    if (isImportingProgram) {
      return;
    }

    try {
      setIsImportingProgram(true);
      const result = await programTransferService.importProgramFromFilePicker(db);

      if (result.canceled) {
        return;
      }

      refresh();
      programService.pushDirtyStrengthHierarchyWithCloud(db).catch((error) => {
        console.warn("Program import cloud sync failed:", error);
      });

      Alert.alert(
        t("programs.list.importedTitle"),
        t("programs.list.importedMessage", { name: result.programName })
      );
    } catch (error) {
      console.error("Program import failed:", error);
      Alert.alert(
        t("programs.list.importFailedTitle"),
        error?.message ?? t("programs.list.importFailedMessage")
      );
    } finally {
      setIsImportingProgram(false);
    }
  };

  return (
    <>
    <ThemedView safe={["top", "left", "right"]}>

      <ThemedHeader
        rightWidth={56}
        right={
          <TouchableOpacity
            style={[
              styles.headerCircle,
              styles.headerCircleAdd,
              { backgroundColor: theme.primary, shadowColor: theme.primary },
            ]}
            accessibilityRole="button"
            accessibilityLabel={t("programs.list.options")}
            hitSlop={8}
            onPress={() => setOptionsBottomSheetVisible(true)}
          >
            <Plus width={19} height={19} color={theme.ink} thickness={2.4} />
          </TouchableOpacity>
        }
      >
        <View style={styles.headerCenter}>
          <ThemedText
            size={12}
            style={styles.headerEyebrow}
            setColor={theme.quietText}
          >
            {t("programs.list.eyebrow")}
          </ThemedText>
          <ThemedTitle type="pageTitle" numberOfLines={1}>
            {t("programs.list.title")}
          </ThemedTitle>
        </View>
      </ThemedHeader>

      <ProgramList
        refreshKey={refreshKey}
        onCreateProgram={() => set_addProgram_Visible(true)}
      />

      <AddProgram 
        visible={addProgram_Visible}
        onClose={() => set_addProgram_Visible(false)}
        onSubmit={handleAdd}/>

    </ThemedView>

    <ThemedBottomSheet
      visible={optionsBottomSheetVisible}
      onClose={() => setOptionsBottomSheetVisible(false)}>

      <View style={styles.bottomsheet_title}>
        <ThemedTitle type="h3" style={{ flex: 10 }}>
          {t("programs.list.options")}
        </ThemedTitle>
      </View>

      <View style={styles.bottomsheet_body}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`${t("aiImport.entry.title")}. ${t("programs.list.importAiHint")}`}
          style={styles.option}
          onPress={() => {
            setOptionsBottomSheetVisible(false);
            navigation.navigate("ImportPage");
          }}>
          <Sparkle width={24} height={24} color={theme.aiBox.icon} thickness={1.5} />
          <View style={styles.option_texts}>
            <ThemedText style={styles.option_text}>
              {t("aiImport.entry.title")}
            </ThemedText>
            <ThemedText style={styles.option_hint} setColor={theme.quietText}>
              {t("programs.list.importAiHint")}
            </ThemedText>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.option,
            isImportingProgram && styles.option_disabled,
          ]}
          disabled={isImportingProgram}
          onPress={() => {
            setOptionsBottomSheetVisible(false);
            handleImportProgram();
          }}>
          {isImportingProgram ? (
            <ActivityIndicator size="small" color={primaryTextColor} />
          ) : (
            <ArrowDown width={24} height={24} />
          )}
          <ThemedText style={styles.option_text}>
            {isImportingProgram ? t("programs.list.importing") : t("programs.list.import")}
          </ThemedText>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.option}
          onPress={() => {
            setOptionsBottomSheetVisible(false);
            set_addProgram_Visible(true);
          }}>
          <PlusCircled width={24} height={24} />
          <ThemedText style={styles.option_text}>
            {t("programs.list.createNew")}
          </ThemedText>
        </TouchableOpacity>
      </View>

    </ThemedBottomSheet>
    </>
  );
}
