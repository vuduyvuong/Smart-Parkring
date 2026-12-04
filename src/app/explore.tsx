import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  FloorComparisonChartCard,
  OccupancyRateChartCard,
  PeakHourChartCard,
  RevenueAnalyticsChartCard,
} from '@/components/parking-charts';
import {
  MoreSectionType,
  useParking,
  WEEKLY_REVENUE_DATA,
} from '@/context/parking-context';
import { buildBackendBaseUrl } from '@/services/api-service';
import { buildMqttBrokerUrl } from '@/services/mqtt-service';

const SECTIONS: { key: MoreSectionType; label: string; icon: string }[] = [
  { key: 'settings', label: 'MQTT & Settings', icon: '⚙️' },
  { key: 'exceptions', label: 'Alerts', icon: '⚠️' },
  { key: 'analytics', label: 'Analytics', icon: '📈' },
  { key: 'bookings', label: 'Bookings', icon: '📅' },
  { key: 'revenue', label: 'Revenue', icon: '💲' },
  { key: 'users', label: 'Users', icon: '👥' },
];

const STAFF_USERS = [
  {
    name: 'John Admin',
    role: 'Administrator',
    email: 'john.admin@parkingpro.io',
    shift: 'All Access',
    status: 'Online',
  },
  {
    name: 'Sarah Nguyen',
    role: 'Gate Supervisor',
    email: 'sarah.n@parkingpro.io',
    shift: 'Morning (06:00 - 14:00)',
    status: 'Online',
  },
  {
    name: 'David Tran',
    role: 'Cashier & Check-Out',
    email: 'david.t@parkingpro.io',
    shift: 'Afternoon (14:00 - 22:00)',
    status: 'Active',
  },
  {
    name: 'Alex Le',
    role: 'Security Patrol',
    email: 'alex.le@parkingpro.io',
    shift: 'Night (22:00 - 06:00)',
    status: 'Offline',
  },
];

export default function ManagementHubScreen() {
  const {
    dataMode,
    setDataMode,
    activeMoreSection,
    setActiveMoreSection,
    bookings,
    toggleBookingStatus,
    addBooking,
    exceptions,
    resolveException,
    hardwareAlerts,
    acknowledgeHardwareAlert,
    clearHardwareAlerts,
    revenueToday,
    sessions,
    mqttConfig,
    mqttBrokerUrl,
    mqttConnected,
    mqttConnectionState,
    mqttStatusText,
    lastMqttMessage,
    disconnectMqtt,
    publishMqtt,
    backendPort,
    backendUrl,
    backendConnected,
    firebaseReady,
    backendProjectId,
    backendStatusText,
    backendLastSyncText,
    liveSessions,
    todayStats,
    refreshBackendData,
    updateServerConnection,
  } = useParking();

  // MQTT & Backend Config Form State (chung 1 Host LAN IP)
  const [mqttHost, setMqttHost] = useState(mqttConfig.host);
  const [mqttWsPort, setMqttWsPort] = useState(
    mqttConfig.wsPort !== null ? String(mqttConfig.wsPort) : '',
  );
  const [backendPortInput, setBackendPortInput] = useState(String(backendPort));
  const [mqttWsPath, setMqttWsPath] = useState(mqttConfig.wsPath);
  const [mqttProtocol, setMqttProtocol] = useState<'ws' | 'wss'>(
    mqttConfig.protocol,
  );
  const [mqttUsername, setMqttUsername] = useState(mqttConfig.username ?? '');
  const [mqttPassword, setMqttPassword] = useState(mqttConfig.password ?? '');
  const [wsValidationError, setWsValidationError] = useState<string | null>(
    null,
  );
  const [syncingBackend, setSyncingBackend] = useState(false);

  const [testTopic, setTestTopic] = useState('smartparking/telemetry');
  const [testPayload, setTestPayload] = useState(
    '{"temperature": 26.7, "humidity": 93.0, "gas": 784, "flame": false}',
  );
  const [publishFeedback, setPublishFeedback] = useState<string | null>(null);

  // Quick Add Booking Form (Demo)
  const [customerName, setCustomerName] = useState('');
  const [vehicleModel, setVehicleModel] = useState('');
  const [bookingSlot, setBookingSlot] = useState('A-18');

  // Settings Toggles (Demo UI)
  const [autoGateOpen, setAutoGateOpen] = useState(true);
  const [aiAllocationEnabled, setAiAllocationEnabled] = useState(true);
  const [overstayAlerts, setOverstayAlerts] = useState(true);
  const [hourlyRate, setHourlyRate] = useState('5.00');

  const parsedWsPort =
    mqttWsPort.trim() === '' ? null : parseInt(mqttWsPort.trim(), 10);
  const parsedBackendPort =
    backendPortInput.trim() === ''
      ? null
      : parseInt(backendPortInput.trim(), 10);
  const previewBrokerUrl = buildMqttBrokerUrl({
    host: mqttHost,
    tcpPort: mqttConfig.tcpPort,
    wsPort:
      parsedWsPort !== null && Number.isInteger(parsedWsPort)
        ? parsedWsPort
        : null,
    wsPath: mqttWsPath,
    protocol: mqttProtocol,
  });
  const previewBackendUrl = buildBackendBaseUrl(
    mqttHost,
    parsedBackendPort !== null && Number.isInteger(parsedBackendPort)
      ? parsedBackendPort
      : null,
  );

  const handleConnectAll = async () => {
    const cleanHost = mqttHost.trim();
    if (!cleanHost) {
      setWsValidationError('Vui lòng nhập địa chỉ IP máy chủ (vd: 192.168.137.1).');
      return;
    }

    if (mqttWsPort.trim() === '') {
      setWsValidationError(
        'Vui lòng nhập cổng WebSocket theo cấu hình HiveMQ Docker (vd: 8000).',
      );
      return;
    }

    const wsPortNum = Number(mqttWsPort.trim());
    if (!Number.isInteger(wsPortNum) || wsPortNum < 1 || wsPortNum > 65535) {
      setWsValidationError('Cổng WebSocket không hợp lệ (1 - 65535).');
      return;
    }

    const apiPortNum = Number(backendPortInput.trim() || '3000');
    if (!Number.isInteger(apiPortNum) || apiPortNum < 1 || apiPortNum > 65535) {
      setWsValidationError('Cổng Backend API không hợp lệ (1 - 65535).');
      return;
    }

    setWsValidationError(null);
    setSyncingBackend(true);
    try {
      await updateServerConnection({
        host: cleanHost,
        wsPort: wsPortNum,
        wsPath: mqttWsPath,
        protocol: mqttProtocol,
        backendPort: apiPortNum,
        username: mqttUsername,
        password: mqttPassword,
      });
    } finally {
      setSyncingBackend(false);
    }
  };

  const handleAddBooking = () => {
    if (!customerName.trim() || !vehicleModel.trim()) return;
    addBooking({
      customer: customerName.trim(),
      vehicle: vehicleModel.trim(),
      slot: bookingSlot.trim().toUpperCase() || 'A-18',
      date: 'May 18, 2026',
      time: '10:00 AM - 1:00 PM',
      status: 'Confirmed',
    });
    setCustomerName('');
    setVehicleModel('');
  };

  const renderDemoNotice = (featureName: string) => (
    <View style={styles.demoNoticeCard}>
      <View style={{ flex: 1 }}>
        <Text style={styles.demoNoticeTitle}>
          🧪 {featureName} — Dữ liệu Demo giả lập
        </Text>
        <Text style={styles.demoNoticeSub}>
          Mục này dùng dữ liệu minh họa cục bộ, không trộn với dữ liệu thật từ ESP32.
        </Text>
      </View>
      <Pressable
        onPress={() => setDataMode(dataMode === 'live' ? 'demo' : 'live')}
        style={styles.demoSwitchChip}>
        <Text style={styles.demoSwitchChipText}>
          {dataMode === 'live' ? 'Mode: Live' : 'Mode: Demo'}
        </Text>
      </Pressable>
    </View>
  );

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}>
      {/* Horizontal Section Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsRow}>
        {SECTIONS.map((sec) => {
          const active = activeMoreSection === sec.key;
          return (
            <Pressable
              key={sec.key}
              onPress={() => setActiveMoreSection(sec.key)}
              style={[styles.sectionTab, active && styles.sectionTabActive]}>
              <Text style={styles.sectionTabIcon}>{sec.icon}</Text>
              <Text
                style={[
                  styles.sectionTabText,
                  active && styles.sectionTabTextActive,
                ]}>
                {sec.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* 1. SETTINGS & HIVEMQ MQTT SECTION */}
      {activeMoreSection === 'settings' && (
        <View style={styles.sectionWrap}>
          {/* MQTT & HiveMQ Docker Config Card */}
          <View style={styles.card}>
            <View style={styles.mqttHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>MQTT Broker (HiveMQ Docker)</Text>
                <Text style={styles.itemMeta}>
                  ESP32 TCP: {mqttConfig.tcpPort} • App kết nối qua WebSocket (WS/WSS)
                </Text>
              </View>
              <View
                style={[
                  styles.badge,
                  {
                    backgroundColor: mqttConnected
                      ? '#dcfce7'
                      : mqttConnectionState === 'unconfigured'
                        ? '#fef3c7'
                        : '#fee2e2',
                  },
                ]}>
                <Text
                  style={[
                    styles.badgeText,
                    {
                      color: mqttConnected
                        ? '#15803d'
                        : mqttConnectionState === 'unconfigured'
                          ? '#b45309'
                          : '#b91c1c',
                    },
                  ]}>
                  {mqttConnected
                    ? 'Connected'
                    : mqttConnectionState === 'unconfigured'
                      ? 'Chưa đặt WS Port'
                      : 'Offline'}
                </Text>
              </View>
            </View>

            <View style={styles.infoNoticeBox}>
              <Text style={styles.infoNoticeText}>
                Kiểm tra cấu hình HiveMQ Docker (config.xml / docker-compose) để lấy đúng cổng WebSocket (thường là 8000 hoặc 8083). Hệ thống không tự mặc định cổng 8080.
              </Text>
            </View>

            <View style={{ gap: 10 }}>
              <Text style={{ fontSize: 12, color: '#374151', fontWeight: '600' }}>
                Trạng thái: {mqttStatusText}
              </Text>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 2 }}>
                  <Text style={styles.fieldLabel}>Server LAN IP (Dùng chung MQTT & Backend)</Text>
                  <TextInput
                    value={mqttHost}
                    onChangeText={setMqttHost}
                    placeholder="192.168.137.1"
                    placeholderTextColor="#9ca3af"
                    autoCapitalize="none"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Backend Port</Text>
                  <TextInput
                    value={backendPortInput}
                    onChangeText={(txt) => {
                      setBackendPortInput(txt.replace(/[^0-9]/g, ''));
                      setWsValidationError(null);
                    }}
                    placeholder="3000"
                    placeholderTextColor="#9ca3af"
                    keyboardType="numeric"
                    style={styles.input}
                  />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>WS Port (HiveMQ)</Text>
                  <TextInput
                    value={mqttWsPort}
                    onChangeText={(txt) => {
                      setMqttWsPort(txt.replace(/[^0-9]/g, ''));
                      setWsValidationError(null);
                    }}
                    placeholder="8000"
                    placeholderTextColor="#9ca3af"
                    keyboardType="numeric"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>WS Path</Text>
                  <TextInput
                    value={mqttWsPath}
                    onChangeText={setMqttWsPath}
                    placeholder="/mqtt"
                    placeholderTextColor="#9ca3af"
                    autoCapitalize="none"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 0.9 }}>
                  <Text style={styles.fieldLabel}>Protocol</Text>
                  <View style={styles.protocolRow}>
                    {(['ws', 'wss'] as const).map((proto) => (
                      <Pressable
                        key={proto}
                        onPress={() => setMqttProtocol(proto)}
                        style={[
                          styles.protocolBtn,
                          mqttProtocol === proto && styles.protocolBtnActive,
                        ]}>
                        <Text
                          style={[
                            styles.protocolText,
                            mqttProtocol === proto && styles.protocolTextActive,
                          ]}>
                          {proto}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              </View>

              {parsedWsPort === 1883 && (
                <Text style={styles.warnHintText}>
                  ⚠️ Lưu ý: 1883 thường là cổng MQTT TCP cho ESP32. Hãy xác nhận lại xem HiveMQ Docker có thực sự mở WebSocket trên cổng 1883 không.
                </Text>
              )}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Username (nếu có)</Text>
                  <TextInput
                    value={mqttUsername}
                    onChangeText={setMqttUsername}
                    placeholder="Optional"
                    placeholderTextColor="#9ca3af"
                    autoCapitalize="none"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Password (nếu có)</Text>
                  <TextInput
                    value={mqttPassword}
                    onChangeText={setMqttPassword}
                    placeholder="Optional"
                    placeholderTextColor="#9ca3af"
                    secureTextEntry
                    style={styles.input}
                  />
                </View>
              </View>

              <View style={styles.urlPreviewBox}>
                <Text style={styles.urlPreviewLabel}>URL kết nối dự kiến:</Text>
                <Text style={styles.urlPreviewValue}>
                  MQTT: {previewBrokerUrl ?? 'Chưa hợp lệ'}
                </Text>
                <Text style={styles.urlPreviewValue}>
                  Backend: {previewBackendUrl ?? 'Chưa hợp lệ'}
                </Text>
                {mqttBrokerUrl && (
                  <Text style={styles.urlActiveValue}>
                    Đang cấu hình: {mqttBrokerUrl} | {backendUrl ?? '--'}
                  </Text>
                )}
              </View>

              {wsValidationError && (
                <Text style={styles.errorText}>{wsValidationError}</Text>
              )}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={handleConnectAll}
                  style={[styles.primaryBtn, { flex: 1, paddingVertical: 11 }]}>
                  <Text style={styles.primaryBtnText}>
                    {syncingBackend ? '⏳ Đang kết nối...' : '🔄 Kết nối HiveMQ & Backend'}
                  </Text>
                </Pressable>
                {(mqttConnected || mqttConnectionState === 'reconnecting') && (
                  <Pressable
                    onPress={disconnectMqtt}
                    style={styles.disconnectBtn}>
                    <Text style={styles.disconnectBtnText}>Ngắt</Text>
                  </Pressable>
                )}
              </View>

              {/* Subscribed Topics List */}
              <View style={styles.topicsBox}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#374151' }}>
                  Subscribed Topics (ESP32 → App):
                </Text>
                <Text style={styles.topicLine}>
                  • smartparking/telemetry (temperature, humidity, gas, flame)
                </Text>
                <Text style={styles.topicLine}>
                  • smartparking/status (capacity, occupied, available, entry_gate, exit_gate)
                </Text>
                <Text style={styles.topicLine}>
                  • smartparking/event (CAR_ENTERED, CAR_EXITED, RFID_INVALID...)
                </Text>
                <Text style={styles.topicLine}>
                  • smartparking/alert (gas_alert, flame_alert)
                </Text>
              </View>

              {/* Last MQTT Message */}
              {lastMqttMessage && (
                <View style={styles.lastMsgBox}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#1d4ed8' }}>
                    Bản tin gần nhất ({lastMqttMessage.timestamp}):
                  </Text>
                  <Text style={{ fontSize: 11, color: '#1e40af' }}>
                    Topic: {lastMqttMessage.topic}
                  </Text>
                  <Text style={{ fontSize: 11, color: '#1e40af' }} numberOfLines={3}>
                    Data: {JSON.stringify(lastMqttMessage.data)}
                  </Text>
                </View>
              )}

              {/* Test Publish Section */}
              <View style={{ marginTop: 6, gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#374151' }}>
                  Test Publish (Kiểm thử luồng JSON):
                </Text>
                <TextInput
                  value={testTopic}
                  onChangeText={setTestTopic}
                  placeholder="smartparking/telemetry"
                  placeholderTextColor="#9ca3af"
                  autoCapitalize="none"
                  style={styles.input}
                />
                <TextInput
                  value={testPayload}
                  onChangeText={setTestPayload}
                  placeholder='{"temperature": 26.7}'
                  placeholderTextColor="#9ca3af"
                  style={styles.input}
                />
                <Pressable
                  onPress={() => {
                    const ok = publishMqtt(testTopic, testPayload);
                    setPublishFeedback(
                      ok
                        ? '✓ Đã gửi bản tin qua HiveMQ!'
                        : '✗ Không thể gửi: chưa kết nối WebSocket HiveMQ',
                    );
                    setTimeout(() => setPublishFeedback(null), 3000);
                  }}
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: '#16a34a', paddingVertical: 10 },
                  ]}>
                  <Text style={styles.primaryBtnText}>📤 Publish to Topic</Text>
                </Pressable>
                {publishFeedback && (
                  <Text
                    style={{
                      fontSize: 12,
                      textAlign: 'center',
                      color: publishFeedback.startsWith('✓') ? '#16a34a' : '#dc2626',
                      fontWeight: '600',
                    }}>
                    {publishFeedback}
                  </Text>
                )}
              </View>
            </View>
          </View>

          {/* Firebase / Storage Status Card */}
          <View style={styles.card}>
            <View style={styles.mqttHeaderRow}>
              <Text style={styles.cardTitle}>Backend & Firebase Firestore</Text>
              <View
                style={[
                  styles.badge,
                  {
                    backgroundColor:
                      backendConnected && firebaseReady
                        ? '#dcfce7'
                        : backendConnected
                          ? '#fef3c7'
                          : '#fee2e2',
                  },
                ]}>
                <Text
                  style={[
                    styles.badgeText,
                    {
                      color:
                        backendConnected && firebaseReady
                          ? '#15803d'
                          : backendConnected
                            ? '#b45309'
                            : '#b91c1c',
                    },
                  ]}>
                  {backendConnected && firebaseReady
                    ? 'Firestore Connected'
                    : backendConnected
                      ? 'Backend OK'
                      : 'Backend Offline'}
                </Text>
              </View>
            </View>
            <Text style={styles.itemMeta}>
              {backendStatusText}
              {backendProjectId ? ` • Project: ${backendProjectId}` : ''}
              {backendLastSyncText ? ` • Đồng bộ lúc ${backendLastSyncText}` : ''}
            </Text>
            <Text style={styles.itemMeta}>
              Collections đang lưu qua Backend: parking_status, telemetry_logs (nhiệt độ, độ ẩm, gas), parking_sessions (xe vào/ra), events, alerts.
            </Text>
            <Pressable
              onPress={() => refreshBackendData()}
              style={[styles.primaryBtn, { paddingVertical: 10 }]}>
              <Text style={styles.primaryBtnText}>🔥 Đồng bộ lại dữ liệu Firebase</Text>
            </Pressable>
          </View>

          {/* Demo System Settings */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Cấu hình Demo UI (Local)</Text>

            <View style={styles.settingRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>Smart AI Slot Allocation (Demo)</Text>
                <Text style={styles.itemMeta}>
                  Mô phỏng gán vị trí tự động ở màn Check-In Demo
                </Text>
              </View>
              <Switch
                value={aiAllocationEnabled}
                onValueChange={setAiAllocationEnabled}
              />
            </View>

            <View style={styles.settingRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>Automatic Barrier Gate (Demo)</Text>
                <Text style={styles.itemMeta}>
                  ESP32 chưa hỗ trợ command subscription từ app
                </Text>
              </View>
              <Switch value={autoGateOpen} onValueChange={setAutoGateOpen} />
            </View>

            <View style={styles.settingRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>Overstay Exception Alerts (Demo)</Text>
                <Text style={styles.itemMeta}>
                  Cảnh báo giả lập trong chế độ Demo
                </Text>
              </View>
              <Switch
                value={overstayAlerts}
                onValueChange={setOverstayAlerts}
              />
            </View>

            <View style={styles.rateBox}>
              <Text style={styles.itemTitle}>Standard Hourly Rate ($/hr - Demo)</Text>
              <TextInput
                value={hourlyRate}
                onChangeText={setHourlyRate}
                keyboardType="decimal-pad"
                style={styles.input}
              />
            </View>
          </View>
        </View>
      )}

      {/* 2. ALERTS / EXCEPTIONS SECTION */}
      {activeMoreSection === 'exceptions' && (
        <View style={styles.sectionWrap}>
          {dataMode === 'live' ? (
            <View style={styles.card}>
              <View style={styles.mqttHeaderRow}>
                <Text style={styles.cardTitle}>
                  Cảnh báo ESP32 ({hardwareAlerts.length})
                </Text>
                {hardwareAlerts.length > 0 && (
                  <Pressable onPress={clearHardwareAlerts}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#dc2626' }}>
                      Xóa lịch sử
                    </Text>
                  </Pressable>
                )}
              </View>
              {hardwareAlerts.length === 0 ? (
                <Text style={styles.itemMeta}>
                  Chưa có cảnh báo nào từ topic smartparking/alert.
                </Text>
              ) : (
                hardwareAlerts.map((alt) => (
                  <View key={alt.id} style={styles.itemCard}>
                    <View style={styles.itemTopRow}>
                      <Text style={styles.itemTitle}>{alt.title}</Text>
                      {!alt.acknowledged ? (
                        <Pressable
                          onPress={() => acknowledgeHardwareAlert(alt.id)}
                          style={styles.resolveBtn}>
                          <Text style={styles.resolveBtnText}>✓ Xác nhận</Text>
                        </Pressable>
                      ) : (
                        <View style={[styles.badge, { backgroundColor: '#f3f4f6' }]}>
                          <Text style={[styles.badgeText, { color: '#4b5563' }]}>
                            Đã xác nhận
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.itemMeta}>
                      {alt.message} • {alt.timeText} •{' '}
                      {alt.active ? `Đang kích hoạt (${alt.severity})` : 'Đã an toàn'}
                    </Text>
                  </View>
                ))
              )}
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Exception Cases Demo ({exceptions.length} Active)
              </Text>
              {exceptions.length === 0 ? (
                <Text style={styles.itemMeta}>
                  All exception alerts have been resolved!
                </Text>
              ) : (
                exceptions.map((ex) => (
                  <View key={ex.id} style={styles.itemCard}>
                    <View style={styles.itemTopRow}>
                      <Text style={styles.itemTitle}>
                        {ex.id} • {ex.type}
                      </Text>
                      <Pressable
                        onPress={() => resolveException(ex.id)}
                        style={styles.resolveBtn}>
                        <Text style={styles.resolveBtnText}>✓ Mark Resolved</Text>
                      </Pressable>
                    </View>
                    <Text style={styles.itemMeta}>
                      Vehicle {ex.vehicle} • Slot {ex.slot} • {ex.time} ({ex.severity}{' '}
                      Severity)
                    </Text>
                  </View>
                ))
              )}
            </View>
          )}
        </View>
      )}

      {/* 3. ANALYTICS SECTION (DEMO) */}
      {activeMoreSection === 'analytics' && (
        <View style={styles.sectionWrap}>
          {renderDemoNotice('Analytics Charts')}
          <PeakHourChartCard />
          <OccupancyRateChartCard />
          <FloorComparisonChartCard />
        </View>
      )}

      {/* 4. BOOKINGS SECTION (DEMO) */}
      {activeMoreSection === 'bookings' && (
        <View style={styles.sectionWrap}>
          {renderDemoNotice('Bookings')}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Create Reservation (Demo)</Text>
            <View style={styles.formRow}>
              <TextInput
                value={customerName}
                onChangeText={setCustomerName}
                placeholder="Customer Name"
                placeholderTextColor="#9ca3af"
                style={styles.input}
              />
              <TextInput
                value={vehicleModel}
                onChangeText={setVehicleModel}
                placeholder="Vehicle (e.g. Mazda CX-5)"
                placeholderTextColor="#9ca3af"
                style={styles.input}
              />
              <View style={styles.inlineAddRow}>
                <TextInput
                  value={bookingSlot}
                  onChangeText={setBookingSlot}
                  placeholder="Slot (A-18)"
                  placeholderTextColor="#9ca3af"
                  style={[styles.input, { flex: 1 }]}
                />
                <Pressable onPress={handleAddBooking} style={styles.primaryBtn}>
                  <Text style={styles.primaryBtnText}>＋ Add Booking</Text>
                </Pressable>
              </View>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Active Bookings ({bookings.length})
            </Text>
            {bookings.map((bk) => {
              const confirmed = bk.status === 'Confirmed';
              return (
                <View key={bk.id} style={styles.itemCard}>
                  <View style={styles.itemTopRow}>
                    <View>
                      <Text style={styles.itemTitle}>
                        {bk.id} • {bk.customer}
                      </Text>
                      <Text style={styles.itemSub}>
                        {bk.vehicle} • Slot {bk.slot}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => toggleBookingStatus(bk.id)}
                      style={[
                        styles.badge,
                        {
                          backgroundColor: confirmed ? '#dbeafe' : '#fef9c3',
                        },
                      ]}>
                      <Text
                        style={[
                          styles.badgeText,
                          { color: confirmed ? '#1d4ed8' : '#a16207' },
                        ]}>
                        {bk.status}
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={styles.itemMeta}>
                    📅 {bk.date} • 🕒 {bk.time}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      )}

      {/* 5. REVENUE SECTION */}
      {activeMoreSection === 'revenue' && (
        <View style={styles.sectionWrap}>
          {dataMode === 'live' ? (
            <>
              <View style={styles.revenueHero}>
                <Text style={styles.revenueHeroLabel}>Doanh thu hôm nay (Firebase)</Text>
                <Text style={styles.revenueHeroVal}>
                  {todayStats.revenueToday.toLocaleString('vi-VN')} {todayStats.currency}
                </Text>
                <Text style={styles.revenueHeroTrend}>
                  {todayStats.vehiclesEnteredToday} lượt vào • {todayStats.activeVehiclesCount} đang gửi • Đơn giá {todayStats.hourlyRate.toLocaleString('vi-VN')} {todayStats.currency}/giờ
                </Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  Lịch sử phiên xe từ Firestore ({liveSessions.length})
                </Text>
                {liveSessions.length === 0 ? (
                  <Text style={styles.itemMeta}>
                    Chưa có giao dịch xe vào/ra nào được lưu trên Firestore.
                  </Text>
                ) : (
                  liveSessions.map((s) => (
                    <View key={s.id} style={styles.revRow}>
                      <View>
                        <Text style={styles.itemTitle}>UID: {s.uid}</Text>
                        <Text style={styles.itemMeta}>
                          {s.status === 'Active' ? 'Đang gửi' : 'Hoàn tất'} • {s.durationText}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.revAmount,
                          s.status === 'Active' && { color: '#2563eb' },
                        ]}>
                        {s.status === 'Active'
                          ? 'Đang gửi'
                          : `${s.fee.toLocaleString('vi-VN')} ${s.currency}`}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </>
          ) : (
            <>
              {renderDemoNotice('Revenue')}
              <View style={styles.revenueHero}>
                <Text style={styles.revenueHeroLabel}>Total Revenue Today (Demo)</Text>
                <Text style={styles.revenueHeroVal}>
                  ${revenueToday.toLocaleString()}
                </Text>
                <Text style={styles.revenueHeroTrend}>
                  +15% vs yesterday • Weekly Total: $43,100
                </Text>
              </View>

              <RevenueAnalyticsChartCard />

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Weekly Revenue Breakdown</Text>
                {WEEKLY_REVENUE_DATA.map((d) => (
                  <View key={d.day} style={styles.revRow}>
                    <Text style={styles.revDay}>{d.day}</Text>
                    <Text style={styles.revTarget}>Target: ${d.target}</Text>
                    <Text style={styles.revAmount}>
                      ${d.revenue.toLocaleString()}
                    </Text>
                  </View>
                ))}
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Recent Transactions (Demo)</Text>
                {sessions.map((s) => (
                  <View key={s.id} style={styles.revRow}>
                    <View>
                      <Text style={styles.itemTitle}>{s.vehicle}</Text>
                      <Text style={styles.itemMeta}>
                        {s.ticketNumber} • {s.duration}
                      </Text>
                    </View>
                    <Text style={styles.revAmount}>${s.fee.toFixed(2)}</Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </View>
      )}

      {/* 6. USERS SECTION (DEMO) */}
      {activeMoreSection === 'users' && (
        <View style={styles.sectionWrap}>
          {renderDemoNotice('Users & Staff')}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>System Operators & Staff</Text>
            {STAFF_USERS.map((u) => (
              <View key={u.email} style={styles.itemCard}>
                <View style={styles.itemTopRow}>
                  <View>
                    <Text style={styles.itemTitle}>{u.name}</Text>
                    <Text style={styles.itemSub}>{u.role}</Text>
                  </View>
                  <View
                    style={[
                      styles.badge,
                      {
                        backgroundColor:
                          u.status === 'Online' ? '#dcfce7' : '#f3f4f6',
                      },
                    ]}>
                    <Text
                      style={[
                        styles.badgeText,
                        {
                          color:
                            u.status === 'Online' ? '#15803d' : '#4b5563',
                        },
                      ]}>
                      {u.status}
                    </Text>
                  </View>
                </View>
                <Text style={styles.itemMeta}>
                  ✉️ {u.email} • 🕒 {u.shift}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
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
  tabsRow: {
    gap: 8,
    paddingBottom: 2,
  },
  sectionTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  sectionTabActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  sectionTabIcon: {
    fontSize: 14,
  },
  sectionTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
  sectionTabTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  sectionWrap: {
    gap: 14,
  },
  demoNoticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 12,
  },
  demoNoticeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400e',
  },
  demoNoticeSub: {
    fontSize: 11,
    color: '#b45309',
  },
  demoSwitchChip: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fcd34d',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  demoSwitchChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#92400e',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 12,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
  },
  mqttHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  infoNoticeBox: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    padding: 10,
  },
  infoNoticeText: {
    fontSize: 12,
    color: '#1e40af',
    lineHeight: 17,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#4b5563',
    marginBottom: 4,
  },
  readOnlyBox: {
    height: 44,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 10,
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  readOnlyText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#4b5563',
  },
  protocolRow: {
    flexDirection: 'row',
    height: 44,
    gap: 4,
  },
  protocolBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f9fafb',
  },
  protocolBtnActive: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  protocolText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#374151',
    textTransform: 'uppercase',
  },
  protocolTextActive: {
    color: '#ffffff',
  },
  warnHintText: {
    fontSize: 11,
    color: '#b45309',
    backgroundColor: '#fffbeb',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  urlPreviewBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 10,
    gap: 2,
  },
  urlPreviewLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
  },
  urlPreviewValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  urlActiveValue: {
    fontSize: 11,
    color: '#2563eb',
    fontWeight: '600',
  },
  errorText: {
    fontSize: 12,
    color: '#dc2626',
    fontWeight: '600',
  },
  disconnectBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fca5a5',
    backgroundColor: '#fef2f2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  disconnectBtnText: {
    color: '#dc2626',
    fontSize: 13,
    fontWeight: '700',
  },
  topicsBox: {
    backgroundColor: '#f9fafb',
    padding: 10,
    borderRadius: 8,
    gap: 4,
    marginTop: 4,
  },
  topicLine: {
    fontSize: 11,
    color: '#4b5563',
  },
  lastMsgBox: {
    backgroundColor: '#eff6ff',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    gap: 2,
  },
  formRow: {
    gap: 8,
  },
  input: {
    height: 44,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#111827',
    backgroundColor: '#f9fafb',
  },
  inlineAddRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  itemCard: {
    backgroundColor: '#f9fafb',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
    gap: 6,
  },
  itemTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  itemSub: {
    fontSize: 12,
    color: '#4b5563',
    marginTop: 2,
  },
  itemMeta: {
    fontSize: 12,
    color: '#6b7280',
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  revenueHero: {
    backgroundColor: '#2563eb',
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
    gap: 4,
  },
  revenueHeroLabel: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    fontWeight: '600',
  },
  revenueHeroVal: {
    color: '#ffffff',
    fontSize: 40,
    fontWeight: '800',
  },
  revenueHeroTrend: {
    color: '#bfdbfe',
    fontSize: 12,
    fontWeight: '600',
  },
  revRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  revDay: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    width: 50,
  },
  revTarget: {
    fontSize: 12,
    color: '#6b7280',
  },
  revAmount: {
    fontSize: 15,
    fontWeight: '800',
    color: '#16a34a',
  },
  resolveBtn: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  resolveBtnText: {
    color: '#15803d',
    fontSize: 12,
    fontWeight: '700',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
    gap: 12,
  },
  rateBox: {
    gap: 8,
    paddingTop: 6,
  },
});
