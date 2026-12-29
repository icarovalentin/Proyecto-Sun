package com.kodaapps.sun;

import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * EX-48: receives the team notices, also with Sun closed. The code of this phone is not sent from
 * here when it changes: that needs the open session, so the app does it the next time it opens.
 */
public class SunPushService extends FirebaseMessagingService {
    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        SunPushNotices.show(this, message.getData());
    }
}
