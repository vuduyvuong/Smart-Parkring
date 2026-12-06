import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useParking } from '@/context/parking-context';

export default function ParkingSlotsScreen() {
  const { liveStatus } = useParking();

  const capacity = Math.max(1, liveStatus.capacity);
  const liveSlots = Array.from({ length: capacity }, (_, idx) => ({
    index: idx + 1,
    code: `S${(idx + 1).toString().padStart(2, '0')}`,
    occupied: liveStatus.hasReceivedStatus && idx < liveStatus.occupied,
  }));

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      <View style={styles.headerBlock}>
        <Text style={styles.title}>Bãi đỗ xe Live (ESP32)</Text>
        <Text style={styles.subtitle}>
          Dữ liệu trực tiếp từ topic smartparking/status (Sức chứa: {capacity} chỗ)
        </Text>
      </View>

      <View style={styles.liveSummaryRow}>
        <View style={styles.liveSummaryCard}>
          <Text style={styles.liveSummaryLabel}>Sức chứa</Text>
          <Text style={styles.liveSummaryVal}>{liveStatus.capacity}</Text>
        </View>
        <View style={styles.liveSummaryCard}>
          <Text style={styles.liveSummaryLabel}>Đang có xe</Text>
          <Text style={[styles.liveSummaryVal, { color: '#dc2626' }]}>
            {liveStatus.hasReceivedStatus ? liveStatus.occupied : '--'}
          </Text>
        </View>
        <View style={styles.liveSummaryCard}>
          <Text style={styles.liveSummaryLabel}>Còn trống</Text>
          <Text style={[styles.liveSummaryVal, { color: '#16a34a' }]}>
            {liveStatus.hasReceivedStatus ? liveStatus.available : '--'}
          </Text>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.filterHeaderRow}>
          <Text style={styles.sectionTitle}>Sơ đồ {capacity} vị trí đỗ xe</Text>
          <Text style={styles.showingCount}>
            {liveStatus.updatedTimeText
              ? `Lúc ${liveStatus.updatedTimeText}`
              : 'Chờ dữ liệu'}
          </Text>
        </View>

        <Text style={styles.liveHintText}>
          ESP32 gửi tổng số xe đang đỗ (occupied) và số chỗ trống (available) qua smartparking/status.
        </Text>

        <View style={styles.slotsGrid}>
          {liveSlots.map((item) => {
            const bg = !liveStatus.hasReceivedStatus
              ? '#94a3b8'
              : item.occupied
                ? '#ef4444'
                : '#22c55e';
            const statusLabel = !liveStatus.hasReceivedStatus
              ? 'Chờ MQTT'
              : item.occupied
                ? 'Đã có xe'
                : 'Còn trống';

            return (
              <View
                key={item.code}
                style={[styles.slotTile, { backgroundColor: bg }]}>
                <Text style={styles.slotFloorTag}>ESP32</Text>
                <Text style={styles.slotNumberText}>{item.code}</Text>
                <Text style={styles.slotPlateText} numberOfLines={1}>
                  {statusLabel}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  content: {
    padding: 14,
    paddingBottom: 32,
    gap: 14,
  },
  headerBlock: {
    gap: 2,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
  },
  subtitle: {
    fontSize: 13,
    color: '#6b7280',
  },
  liveSummaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  liveSummaryCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    alignItems: 'center',
    gap: 4,
  },
  liveSummaryLabel: {
    fontSize: 12,
    color: '#6b7280',
    fontWeight: '600',
  },
  liveSummaryVal: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111827',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 12,
  },
  filterHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
  },
  showingCount: {
    fontSize: 12,
    color: '#6b7280',
    fontWeight: '600',
  },
  liveHintText: {
    fontSize: 12,
    color: '#6b7280',
    lineHeight: 17,
  },
  slotsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  slotTile: {
    width: '31%',
    flexGrow: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8,
    minHeight: 76,
    justifyContent: 'space-between',
  },
  slotFloorTag: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 10,
    fontWeight: '700',
  },
  slotNumberText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
  },
  slotPlateText: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 10,
    fontWeight: '600',
  },
});
