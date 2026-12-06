import {
  addNotificationResponseReceivedListener,
  AndroidImportance,
  AndroidNotificationPriority,
  AndroidNotificationVisibility,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { Platform } from 'react-native';

export const EMERGENCY_NOTIFICATION_CHANNEL_ID = 'emergency-alerts';

if (Platform.OS !== 'web') {
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      priority: AndroidNotificationPriority.MAX,
    }),
  });
}

class NotificationService {
  private initialized = false;

  public async init(): Promise<boolean> {
    if (Platform.OS === 'web') {
      return false;
    }

    try {
      if (Platform.OS === 'android') {
        await setNotificationChannelAsync(EMERGENCY_NOTIFICATION_CHANNEL_ID, {
          name: 'Cảnh báo khẩn cấp (Lửa & Khí Gas)',
          importance: AndroidImportance.MAX,
          vibrationPattern: [0, 300, 150, 300, 150, 400],
          lightColor: '#EF4444',
          sound: 'default',
          bypassDnd: true,
          lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
        });
      }

      const { status: existingStatus } = await getPermissionsAsync();
      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
        const { status } = await requestPermissionsAsync();
        finalStatus = status;
      }

      this.initialized = finalStatus === 'granted';
      return this.initialized;
    } catch (err) {
      console.warn('[Notifications] Init warning:', err);
      return false;
    }
  }

  public async sendEmergencyNotification(params: {
    title: string;
    body: string;
    data?: Record<string, unknown>;
  }): Promise<boolean> {
    if (Platform.OS === 'web') {
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        window.Notification.permission === 'granted'
      ) {
        new window.Notification(params.title, { body: params.body });
        return true;
      }
      return false;
    }

    try {
      if (!this.initialized) {
        const granted = await this.init();
        if (!granted) {
          return false;
        }
      }

      await scheduleNotificationAsync({
        content: {
          title: params.title,
          body: params.body,
          sound: 'default',
          priority: AndroidNotificationPriority.MAX,
          color: '#dc2626',
          vibrate: [0, 300, 150, 300, 150, 400],
          data: params.data ?? {},
        },
        trigger:
          Platform.OS === 'android'
            ? { channelId: EMERGENCY_NOTIFICATION_CHANNEL_ID }
            : null,
      });

      return true;
    } catch (err) {
      console.warn('[Notifications] Failed to schedule notification:', err);
      return false;
    }
  }

  public addTapListener(onTap: () => void): () => void {
    if (Platform.OS === 'web') {
      return () => {};
    }

    const subscription = addNotificationResponseReceivedListener(() => {
      onTap();
    });

    return () => {
      subscription.remove();
    };
  }
}

export const notificationService = new NotificationService();
