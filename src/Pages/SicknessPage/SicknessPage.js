import { useCallback, useState } from "react";
import {
  Alert,
  Image,
  Platform,
  ScrollView,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useRoomForWorkoutBar } from "@contexts/WorkoutBarInsetContext";
import { useTranslation } from "@localization";

import styles from "./SicknessPageStyle";
import { Colors } from "../../Resources/GlobalStyling/colors";
import { programService } from "../../Services";
import {
  ThemedButton,
  ThemedHeader,
  ThemedStateBlock,
  ThemedModal,
  ThemedText,
  ThemedTextInput,
  ThemedTitle,
  ThemedView,
} from "../../Resources/ThemedComponents";
import {
  formatDate,
  normalizeLocalDateString,
  parseCustomDate,
} from "../../Utils/dateUtils";
import {
  DEFAULT_SICKNESS_TYPE,
  SICKNESS_TYPES,
  getSicknessTypeLabelKey,
} from "../../Resources/Images/sicknessTypes";

function getTodayLabel() {
  return formatDate(new Date());
}

function mapSicknessRecord(record) {
  return {
    id: String(record.sickness_id),
    startDate: record.start_date,
    endDate: record.end_date,
    sicknessType: record.sickness_type?.trim() || DEFAULT_SICKNESS_TYPE,
    note: record.note?.trim() ?? "",
  };
}

function getSicknessTypeImage(sicknessType) {
  const foundType = SICKNESS_TYPES.find((type) => type.value === sicknessType);
  return (foundType ?? SICKNESS_TYPES[0]).image;
}

function getSicknessDateRange(record, t) {
  if (!record.endDate) {
    return t("calendar.sickness.ongoingRange", { start: record.startDate });
  }

  if (record.endDate === record.startDate) {
    return record.startDate;
  }

  return `${record.startDate} - ${record.endDate}`;
}

function isEndDateBeforeStartDate(startDate, endDate) {
  return parseCustomDate(endDate) < parseCustomDate(startDate);
}

export default function SicknessPage() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const db = useSQLiteContext();
  const footerStyle = useRoomForWorkoutBar(styles.footer);
  const todayLabel = getTodayLabel();
  const [startDate, setStartDate] = useState(todayLabel);
  const [endDate, setEndDate] = useState("");
  const [sicknessType, setSicknessType] = useState(DEFAULT_SICKNESS_TYPE);
  const [note, setNote] = useState("");
  const [records, setRecords] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [registerModalVisible, setRegisterModalVisible] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [datePickerTarget, setDatePickerTarget] = useState(null);

  const primaryTextColor = theme.primaryText ?? theme.primary;
  const sicknessColor = theme.planned;
  const sicknessBorderColor =
    theme.plannedDark ?? sicknessColor;
  const cardBorder = theme.cardBorder ?? theme.border ?? theme.iconColor ?? theme.text;
  const innerSurface = theme.uiBackground ?? theme.cardBackground ?? theme.background;
  const quietText = theme.quietText ?? theme.iconColor ?? theme.text;
  const titleColor = theme.title ?? theme.text;
  const invertedText = theme.textInverted ?? theme.background;
  const dangerColor = theme.danger;
  const normalizedStartDate = normalizeLocalDateString(startDate);
  const normalizedEndDate = endDate.trim()
    ? normalizeLocalDateString(endDate)
    : null;
  const endDateError =
    normalizedStartDate &&
    normalizedEndDate &&
    isEndDateBeforeStartDate(normalizedStartDate, normalizedEndDate)
      ? t("calendar.sickness.endBeforeStart")
      : null;
  const canSave = Boolean(normalizedStartDate) && !endDateError && !saving;
  const isEditing = Boolean(selectedRecord);
  const datePickerValue =
    datePickerTarget === "end" && endDate
      ? parseCustomDate(endDate)
      : parseCustomDate(startDate);

  const resetRegisterForm = () => {
    setStartDate(getTodayLabel());
    setEndDate("");
    setSicknessType(DEFAULT_SICKNESS_TYPE);
    setNote("");
    setDatePickerTarget(null);
  };

  const openRegisterModal = () => {
    setSelectedRecord(null);
    resetRegisterForm();
    setRegisterModalVisible(true);
  };

  const openEditModal = (record) => {
    setSelectedRecord(record);
    setStartDate(record.startDate);
    setEndDate(record.endDate ?? "");
    setSicknessType(record.sicknessType || DEFAULT_SICKNESS_TYPE);
    setNote(record.note ?? "");
    setDatePickerTarget(null);
    setRegisterModalVisible(true);
  };

  const closeRegisterModal = () => {
    setRegisterModalVisible(false);
    setSelectedRecord(null);
    resetRegisterForm();
  };

  const openDatePicker = (target) => {
    setDatePickerTarget(target);
  };

  const handleDatePickerChange = (event, selectedDate) => {
    if (event.type === "dismissed" || !selectedDate) {
      setDatePickerTarget(null);
      return;
    }

    const formattedDate = formatDate(selectedDate);

    if (datePickerTarget === "start") {
      setStartDate(formattedDate);

      if (
        endDate &&
        isEndDateBeforeStartDate(formattedDate, normalizeLocalDateString(endDate))
      ) {
        setEndDate("");
      }
    }

    if (datePickerTarget === "end") {
      setEndDate(formattedDate);
    }

    setDatePickerTarget(null);
  };

  const loadSicknessRecords = useCallback(async () => {
    try {
      setHistoryLoading(true);
      const sicknessRecords = await programService.getSicknessPeriods(db);
      setRecords(sicknessRecords.map(mapSicknessRecord));
    } catch (error) {
      console.error("Failed to load sickness history:", error);
    } finally {
      setHistoryLoading(false);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      loadSicknessRecords();
    }, [loadSicknessRecords])
  );

  const handleSaveDraft = async () => {
    if (!canSave) {
      return;
    }

    try {
      setSaving(true);
      const sicknessPayload = {
        startDate: normalizedStartDate,
        endDate: normalizedEndDate,
        sicknessType,
        note: note.trim() || null,
      };

      if (selectedRecord?.id) {
        await programService.updateSicknessPeriod(db, {
          sicknessId: Number(selectedRecord.id),
          ...sicknessPayload,
        });
      } else {
        await programService.createSicknessPeriod(db, sicknessPayload);
      }

      await loadSicknessRecords();
      closeRegisterModal();
    } catch (error) {
      console.error("Failed to save sickness period:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSelectedRecord = () => {
    if (!selectedRecord?.id || saving) {
      return;
    }

    Alert.alert(
      t("calendar.sickness.deleteTitle"),
      t("calendar.sickness.deleteMessage"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.delete"),
          style: "destructive",
          onPress: async () => {
            try {
              setSaving(true);
              await programService.deleteSicknessPeriod(db, {
                sicknessId: Number(selectedRecord.id),
              });
              await loadSicknessRecords();
              closeRegisterModal();
            } catch (error) {
              console.error("Failed to delete sickness period:", error);
            } finally {
              setSaving(false);
            }
          },
        },
      ]
    );
  };

  return (
    <ThemedView safe={["top", "left", "right"]} style={styles.container}>
      <ThemedHeader>
        <View style={styles.pageHeaderTitleGroup}>
          <ThemedText
            size={12}
            style={styles.pageHeaderTitleEyebrow}
            setColor={quietText}
          >
            {t("calendar.sickness.eyebrow")}
          </ThemedText>
          <ThemedTitle
            type="pageTitle"
            style={styles.pageHeaderTitleMain}
            numberOfLines={1}
          >
            {t("calendar.sickness.title")}
          </ThemedTitle>
        </View>
      </ThemedHeader>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.sectionHeader}>
          <ThemedText style={styles.sectionEyebrow} setColor={primaryTextColor}>
            {t("calendar.sickness.historyEyebrow")}
          </ThemedText>
          <ThemedText style={styles.sectionTitle} setColor={titleColor}>
            {t("calendar.sickness.historyTitle")}
          </ThemedText>
        </View>

        {historyLoading && records.length === 0 && (
          <ThemedStateBlock
            style={styles.loadingState}
            message={t("calendar.sickness.loadingHistory")}
          />
        )}

        {!historyLoading && records.length === 0 && (
          <View
            style={[
              styles.emptyHistory,
              {
                backgroundColor: theme.cardBackground ?? innerSurface,
                borderColor: cardBorder,
              },
            ]}
          >
            <ThemedText style={styles.emptyHistoryText} setColor={quietText}>
              {t("calendar.sickness.empty")}
            </ThemedText>
          </View>
        )}

        {records.map((record) => (
          <TouchableOpacity
            key={record.id}
            accessibilityRole="button"
            activeOpacity={0.86}
            onPress={() => openEditModal(record)}
            style={[
              styles.historyItem,
              {
                backgroundColor: theme.cardBackground ?? innerSurface,
                borderColor: cardBorder,
              },
            ]}
          >
            <View style={styles.historyTopRow}>
              <View style={styles.historyDetails}>
                <ThemedText style={styles.historyDate} setColor={titleColor}>
                  {getSicknessDateRange(record, t)}
                </ThemedText>
                <ThemedText style={styles.historyNote} setColor={quietText}>
                  {record.note || t("calendar.sickness.noNote")}
                </ThemedText>
              </View>

              <View
                style={[
                  styles.historyTypeImageFrame,
                  {
                    borderColor: sicknessBorderColor,
                  },
                ]}
                accessible
                accessibilityLabel={
                  getSicknessTypeLabelKey(record.sicknessType)
                    ? t(getSicknessTypeLabelKey(record.sicknessType))
                    : record.sicknessType
                }
              >
                <Image
                  source={getSicknessTypeImage(record.sicknessType)}
                  style={styles.historyTypeImage}
                  resizeMode="cover"
                />
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <View style={[footerStyle, { borderTopColor: cardBorder }]}>
        <ThemedButton
          title={t("calendar.sickness.newPeriod")}
          variant="primary"
          onPress={openRegisterModal}
          fullWidth
        />
      </View>

      <ThemedModal
        visible={registerModalVisible}
        onClose={closeRegisterModal}
        title={
          isEditing
            ? t("calendar.sickness.editPeriod")
            : t("calendar.sickness.newPeriod")
        }
        style={[
          styles.registerModal,
          {
            borderColor: sicknessBorderColor,
          },
        ]}
        contentStyle={styles.registerModalContent}
      >
        <ScrollView
        keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.registerModalScroll}
        >
          <View style={styles.dateRow}>
            <View style={styles.dateField}>
              <ThemedText style={styles.fieldLabel} setColor={quietText}>
                {t("calendar.sickness.startDate")}
              </ThemedText>
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={() => openDatePicker("start")}
                style={[
                  styles.datePickerField,
                  {
                    backgroundColor: theme.uiBackground,
                    borderColor: cardBorder,
                  },
                ]}
              >
                <ThemedText
                  style={styles.datePickerText}
                  setColor={titleColor}
                >
                  {startDate}
                </ThemedText>
              </TouchableOpacity>
            </View>

            <View style={styles.dateField}>
              <ThemedText style={styles.fieldLabel} setColor={quietText}>
                {t("calendar.sickness.endDate")}
              </ThemedText>
              <TouchableOpacity
                activeOpacity={0.82}
                onPress={() => openDatePicker("end")}
                style={[
                  styles.datePickerField,
                  {
                    backgroundColor: theme.uiBackground,
                    borderColor: endDateError ? theme.danger : cardBorder,
                  },
                ]}
              >
                <ThemedText
                  style={styles.datePickerText}
                  setColor={endDate ? titleColor : quietText}
                >
                  {endDate || t("calendar.sickness.optional")}
                </ThemedText>
              </TouchableOpacity>

              {!!endDate && (
                <TouchableOpacity
                  activeOpacity={0.78}
                  onPress={() => setEndDate("")}
                  style={styles.clearEndDateButton}
                >
                  <ThemedText
                    style={styles.clearEndDateText}
                    setColor={quietText}
                  >
                    {t("calendar.sickness.clearEndDate")}
                  </ThemedText>
                </TouchableOpacity>
              )}

              {!!endDateError && (
                <ThemedText
                  style={styles.dateErrorText}
                  setColor={theme.danger}
                >
                  {endDateError}
                </ThemedText>
              )}
            </View>
          </View>

          <View style={styles.sicknessTypeGrid}>
            {SICKNESS_TYPES.map((type) => {
              const selected = sicknessType === type.value;

              return (
                <TouchableOpacity
                  key={type.value}
                  activeOpacity={0.84}
                  onPress={() => setSicknessType(type.value)}
                  style={styles.sicknessTypeOption}
                >
                  <View
                    style={[
                      styles.sicknessTypeImageCard,
                      {
                        borderColor: selected ? sicknessBorderColor : cardBorder,
                      },
                    ]}
                  >
                    <Image
                      source={type.image}
                      style={styles.sicknessTypeImage}
                      resizeMode="cover"
                    />
                  </View>
                  <ThemedText
                    style={styles.sicknessTypeLabel}
                    setColor={selected ? sicknessColor : titleColor}
                    numberOfLines={2}
                  >
                    {t(type.labelKey)}
                  </ThemedText>
                </TouchableOpacity>
              );
            })}
          </View>

          <View>
            <ThemedText style={styles.fieldLabel} setColor={quietText}>
              {t("calendar.sickness.note")}
            </ThemedText>
            <ThemedTextInput
              value={note}
              onChangeText={setNote}
              placeholder={t("calendar.sickness.notePlaceholder")}
              multiline
              textAlignVertical="top"
              inputStyle={styles.noteInput}
            />
          </View>
        </ScrollView>

        {isEditing && (
          <TouchableOpacity
            activeOpacity={0.82}
            onPress={handleDeleteSelectedRecord}
            disabled={saving}
            style={[
              styles.deleteButton,
              {
                borderColor: dangerColor,
                opacity: saving ? 0.44 : 1,
              },
            ]}
          >
            <ThemedText style={styles.deleteButtonText} setColor={dangerColor}>
              {t("calendar.sickness.deleteButton")}
            </ThemedText>
          </TouchableOpacity>
        )}

        <View style={styles.registerModalButtons}>
          <TouchableOpacity
            activeOpacity={0.82}
            onPress={closeRegisterModal}
            style={[
              styles.registerModalButton,
              {
                borderColor: cardBorder,
              },
            ]}
          >
            <ThemedText
              style={styles.registerModalButtonText}
              setColor={titleColor}
            >
              {t("common.cancel")}
            </ThemedText>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.82}
            onPress={handleSaveDraft}
            disabled={!canSave}
            style={[
              styles.registerModalButton,
              {
                backgroundColor: sicknessColor,
                borderColor: sicknessBorderColor,
                opacity: canSave ? 1 : 0.44,
              },
            ]}
          >
            <ThemedText
              style={styles.registerModalButtonText}
              setColor={invertedText}
            >
              {saving
                ? t("calendar.sickness.saving")
                : isEditing
                  ? t("calendar.sickness.saveChanges")
                  : t("common.save")}
            </ThemedText>
          </TouchableOpacity>
        </View>
      </ThemedModal>

      {!!datePickerTarget && (
        <DateTimePicker
          value={datePickerValue}
          mode="date"
          display={Platform.OS === "android" ? "calendar" : "default"}
          minimumDate={
            datePickerTarget === "end"
              ? parseCustomDate(startDate)
              : undefined
          }
          onChange={handleDatePickerChange}
        />
      )}
    </ThemedView>
  );
}
