"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormik } from "formik";
import * as Yup from "yup";
import {
  Alert,
  Card,
  CardBody,
  Col,
  Container,
  Form,
  FormFeedback,
  Input,
  Label,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Row,
} from "reactstrap";
import ReCAPTCHA from "react-google-recaptcha";
import { GoogleOAuthProvider, GoogleLogin } from "@react-oauth/google";

import axiosInstance from "@/lib/api";
import { useWhitelabel } from "@/lib/useWhitelabel";
import { useGeolocation } from "@/lib/useGeolocation";
import TwoFactorChallenge from "@/components/TwoFactorChallenge";
import CrystalIcon from "@/components/CrystalIcon";
import LocationRequiredModal from "@/components/LocationRequiredModal";

// Same hydration-safe pattern as useAuthToken.js: getServerSnapshot always
// false (SSR/first client paint can't know the query string's redirect
// reason), getSnapshot reads the real one once mounted. Set by
// useIdleLogout's redirect (?reason=idle).
const noopSubscribe = () => () => {};
const getIdleReasonSnapshot = () => new URLSearchParams(window.location.search).get("reason") === "idle";
const getIdleReasonServerSnapshot = () => false;

// Same pattern, set by useVpnGuard's redirect (?reason=vpn) when a VPN was
// detected mid-session -- see DashboardHeader's handleVpnLogout.
const getVpnReasonSnapshot = () => new URLSearchParams(window.location.search).get("reason") === "vpn";
const getVpnReasonServerSnapshot = () => false;

// Same pattern again, set by AccountDangerZone's own redirects right after
// a successful Suspend/Delete Account action.
const getSuspendedReasonSnapshot = () => new URLSearchParams(window.location.search).get("reason") === "suspended";
const getDeletedReasonSnapshot = () => new URLSearchParams(window.location.search).get("reason") === "deleted";
const getReasonServerSnapshot = () => false;

// Registered in cmsComponentRegistry.js under linkURL "login" -- resolved
// and rendered by CmsPageView (src/components/CmsPageView.js) exactly like
// HomeLanding, so /login gets the same SiteNav header as every other CMS
// page and its CMS "login" record (PassVaultpanel > Pages) drives the tab
// title the same way every other page's does.
export default function LoginForm() {
  const router = useRouter();
  const { whitelabel } = useWhitelabel();
  const [errorMessage, setErrorMessage] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [captchaToken, setCaptchaToken] = useState(null);
  // Read via useSyncExternalStore + window.location rather than Next.js's
  // useSearchParams, so this doesn't need its own Suspense boundary.
  const idleLogoutNotice = useSyncExternalStore(
    noopSubscribe,
    getIdleReasonSnapshot,
    getIdleReasonServerSnapshot
  );
  const vpnLogoutNotice = useSyncExternalStore(
    noopSubscribe,
    getVpnReasonSnapshot,
    getVpnReasonServerSnapshot
  );
  const suspendedNotice = useSyncExternalStore(
    noopSubscribe,
    getSuspendedReasonSnapshot,
    getReasonServerSnapshot
  );
  const deletedNotice = useSyncExternalStore(
    noopSubscribe,
    getDeletedReasonSnapshot,
    getReasonServerSnapshot
  );
  // Set once /login or /google responds with otpRequired instead of a
  // token -- while this is non-null the card shows TwoFactorChallenge
  // instead of the credentials form.
  const [otpChallenge, setOtpChallenge] = useState(null);
  // "Forgot your password?" opens this instead of the email-reset page:
  // signing in with Google gets the client back into the same account.
  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const toggleForgotModal = () => setForgotModalOpen((open) => !open);

  // Mandatory, not optional -- both password login and Google sign-in are
  // blocked behind LocationRequiredModal (rendered at the bottom of this
  // component) until status is "granted". PassVaultapi's loginService/
  // googleSignInService/registerService independently re-check this
  // server-side (requireGeolocation), so this gate is about UX, not the
  // only enforcement.
  const geolocation = useGeolocation();
  const locationGranted = geolocation.status === "granted";

  // Both driven by the admin's White Label config (PassVaultpanel > White
  // Label), not hardcoded here -- an operator can flip either on/off, or
  // swap keys, without a frontend deploy.
  const recaptchaRequired = !!whitelabel?.isRecatchEnable && !!whitelabel?.recatchKey;
  const googleEnabled = !!whitelabel?.isGoogleLogin && !!whitelabel?.googleKey;

  // The Google button needs a pixel width (no "100%" support), so measure
  // its wrapper to make it match the Log In button above it. The wrapper
  // only mounts once location is granted, so the observer has to (re)attach
  // then too -- measuring on mount alone left it at the 300px fallback,
  // spilling out of narrow cards. Google caps the width at 400px and needs
  // at least 200px, hence the clamp.
  const googleButtonWrapperRef = useRef(null);
  const [googleButtonWidth, setGoogleButtonWidth] = useState(300);
  const showGoogleButton = googleEnabled && locationGranted;

  useEffect(() => {
    const wrapper = googleButtonWrapperRef.current;
    if (!showGoogleButton || !wrapper) return;
    const updateWidth = () => {
      const width = Math.floor(wrapper.getBoundingClientRect().width);
      if (width > 0) setGoogleButtonWidth(Math.min(400, Math.max(200, width)));
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [showGoogleButton]);

  const validation = useFormik({
    initialValues: { identifier: "", password: "" },
    validationSchema: Yup.object({
      // Could be an email or a username (PassVaultapi's loginService routes
      // by shape -- "@" present means email, otherwise username), so this
      // only checks presence, not email format.
      identifier: Yup.string().required("Please enter your email or username"),
      password: Yup.string().required("Please enter your password"),
    }),
    onSubmit: async (values) => {
      if (recaptchaRequired && !captchaToken) {
        setErrorMessage("Please complete the reCAPTCHA challenge.");
        return;
      }
      if (!locationGranted) {
        // The modal is already showing in this case -- nothing more to do
        // here than refuse to submit without coordinates.
        return;
      }
      setErrorMessage(null);
      setIsSubmitting(true);
      try {
        const { result } = await axiosInstance.post("/vault/auth/login", {
          identifier: values.identifier,
          password: values.password,
          latitude: geolocation.coords.latitude,
          longitude: geolocation.coords.longitude,
          ...(recaptchaRequired ? { recaptchaToken: captchaToken } : {}),
        });
        if (result?.otpRequired) {
          setOtpChallenge(result);
        } else {
          router.push("/dashboard");
        }
      } catch (err) {
        setErrorMessage(err?.message || "Unable to sign in. Please try again.");
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  const handleGoogleCredential = async (credentialResponse) => {
    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      // This one is live today -- PassVaultapi's POST /vault/auth/google
      // already verifies the ID token and finds-or-creates the client.
      // The Google button itself only renders once locationGranted is true
      // (see below), so geolocation.coords is guaranteed here.
      const { result } = await axiosInstance.post("/vault/auth/google", {
        idToken: credentialResponse.credential,
        latitude: geolocation.coords.latitude,
        longitude: geolocation.coords.longitude,
      });
      if (result?.otpRequired) {
        setOtpChallenge(result);
      } else {
        router.push("/dashboard");
      }
    } catch (err) {
      setErrorMessage(err?.message || "Google sign-in failed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    // .account-pages/.bg-overlay (a position:absolute, inset:0 dark layer)
    // had no background image behind it anywhere in this stylesheet -- it
    // was dead template scaffolding that did nothing but sit on top of
    // SiteNav and swallow every click on the menu. Replaced with a plain
    // tinted backdrop so the login page still reads as its own distinct
    // section instead of a bare content page like About Us/News.
    <div className="bg-primary bg-opacity-10 min-vh-100 d-flex align-items-center py-5">
      <Container>
        <Row className="justify-content-center">
          <Col lg={6} md={8} xl={4}>
            <Card>
              <CardBody className="p-4">
                <div className="text-center">
                  <Link href="/" className="text-decoration-none d-inline-flex flex-column align-items-center gap-2">
                    <CrystalIcon icon="bx-lock-alt" size={64} />
                    <h3 className="fw-bold mb-0 pv-holo-text">PassVault</h3>
                  </Link>
                </div>
                {otpChallenge ? (
                  <TwoFactorChallenge
                    pendingToken={otpChallenge.pendingToken}
                    qrCode={otpChallenge.qrCode}
                    otpType={otpChallenge.otpType}
                    onVerified={() => router.push("/dashboard")}
                    onCancel={() => setOtpChallenge(null)}
                  />
                ) : (
                  <>
                <h4 className="font-size-18 text-muted mt-2 text-center mb-4">Welcome back</h4>

                {idleLogoutNotice ? (
                  <Alert color="info" className="py-2 px-3">
                    You were signed out after a period of inactivity. Please sign in again.
                  </Alert>
                ) : null}

                {vpnLogoutNotice ? (
                  <Alert color="warning" className="py-2 px-3">
                    You were signed out because a VPN was detected. Please disable your VPN, then sign in again.
                  </Alert>
                ) : null}

                {suspendedNotice ? (
                  <Alert color="warning" className="py-2 px-3">
                    Your account has been suspended. Signing back in reactivates it right away.
                  </Alert>
                ) : null}

                {deletedNotice ? (
                  <Alert color="info" className="py-2 px-3">
                    Your account has been deleted.
                  </Alert>
                ) : null}

                <Form
                  className="form-horizontal"
                  onSubmit={(e) => {
                    e.preventDefault();
                    validation.handleSubmit();
                  }}
                >
                  {errorMessage && <Alert color="danger">{errorMessage}</Alert>}

                  <div className="mb-3">
                    <Label className="form-label">Email or Username</Label>
                    <Input
                      name="identifier"
                      type="text"
                      placeholder="Enter email or username"
                      onChange={validation.handleChange}
                      onBlur={validation.handleBlur}
                      value={validation.values.identifier}
                      invalid={!!(validation.touched.identifier && validation.errors.identifier)}
                    />
                    {validation.touched.identifier && validation.errors.identifier ? (
                      <FormFeedback type="invalid">{validation.errors.identifier}</FormFeedback>
                    ) : null}
                  </div>

                  <div className="mb-3">
                    <Label className="form-label">Password</Label>
                    <Input
                      name="password"
                      type="password"
                      placeholder="Enter password"
                      onChange={validation.handleChange}
                      onBlur={validation.handleBlur}
                      value={validation.values.password}
                      invalid={!!(validation.touched.password && validation.errors.password)}
                    />
                    {validation.touched.password && validation.errors.password ? (
                      <FormFeedback type="invalid">{validation.errors.password}</FormFeedback>
                    ) : null}
                  </div>

                  <div className="text-end mb-3">
                    <button
                      type="button"
                      className="btn btn-link p-0 text-muted text-decoration-none"
                      onClick={toggleForgotModal}
                    >
                      <i className="mdi mdi-lock" /> Forgot your password?
                    </button>
                  </div>

                  {recaptchaRequired ? (
                    <div className="mb-3 d-flex justify-content-center">
                      <ReCAPTCHA sitekey={whitelabel.recatchKey} onChange={setCaptchaToken} />
                    </div>
                  ) : null}

                  <div className="d-grid mt-3">
                    <button
                      className="btn btn-primary waves-effect waves-light"
                      type="submit"
                      disabled={isSubmitting || !locationGranted}
                    >
                      {isSubmitting ? "Signing in..." : "Log In"}
                    </button>
                  </div>

                  {showGoogleButton ? (
                    <>
                      <div className="d-flex align-items-center my-4" role="separator" aria-label="or">
                        <hr className="flex-grow-1 m-0" />
                        <span className="px-3 text-muted text-uppercase small fw-medium">or</span>
                        <hr className="flex-grow-1 m-0" />
                      </div>
                      <div
                        ref={googleButtonWrapperRef}
                        className="w-100 d-flex justify-content-center overflow-hidden"
                      >
                        <GoogleOAuthProvider clientId={whitelabel.googleKey}>
                          <GoogleLogin
                            onSuccess={handleGoogleCredential}
                            onError={() => setErrorMessage("Google sign-in failed. Please try again.")}
                            text="signin_with"
                            theme="filled_blue"
                            shape="rectangular"
                            size="large"
                            logo_alignment="center"
                            width={String(googleButtonWidth)}
                          />
                        </GoogleOAuthProvider>
                      </div>
                    </>
                  ) : null}
                </Form>
                  </>
                )}
              </CardBody>
            </Card>
          </Col>
        </Row>
      </Container>
      <Modal isOpen={forgotModalOpen} toggle={toggleForgotModal} centered>
        <ModalHeader toggle={toggleForgotModal}>Forgot your password?</ModalHeader>
        <ModalBody>
          <p className="mb-2">
            No problem -- you can still get into your existing account by signing in with Google.
          </p>
          <p className="mb-0 text-muted">
            Use the same Google account (same email address) you registered with, and you&apos;ll
            land straight back in your PassVault account with all your data.
          </p>
        </ModalBody>
        <ModalFooter>
          <button type="button" className="btn btn-primary" onClick={toggleForgotModal}>
            {showGoogleButton ? "Got it -- sign in with Google" : "Got it"}
          </button>
        </ModalFooter>
      </Modal>
      <LocationRequiredModal
        isOpen={!locationGranted && geolocation.status !== "checking"}
        status={geolocation.status}
        error={geolocation.error}
        onEnableLocation={geolocation.request}
      />
    </div>
  );
}
