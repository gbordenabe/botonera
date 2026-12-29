import test from 'node:test';
import assert from 'node:assert/strict';
import { isCableLabel, classifyDevices, findDevice, preferredCable, cableInfo } from '../../src/shared/cable.js';

const dev = (kind, deviceId, label) => ({ kind, deviceId, label });
const REAL = [
  dev('audioinput', 'default', 'Predeterminado - Micrófono (2- USB Microphone)'),
  dev('audioinput', 'communications', 'Comunicaciones - Micrófono (2- USB Microphone)'),
  dev('audioinput', 'm1', 'Micrófono (2- USB Microphone)'),
  dev('audioinput', 'm2', 'CABLE Output (VB-Audio Virtual Cable)'),
  dev('audiooutput', 'default', 'Predeterminado - Altavoces (Realtek(R) Audio)'),
  dev('audiooutput', 'communications', 'Comunicaciones - Altavoces (Realtek(R) Audio)'),
  dev('audiooutput', 's1', 'Altavoces (Realtek(R) Audio)'),
  dev('audiooutput', 's2', 'CABLE In 16ch (VB-Audio Virtual Cable)'),
  dev('audiooutput', 's3', 'CABLE Input (VB-Audio Virtual Cable)'),
  dev('videoinput', 'v1', 'Cámara'),
];

test('reconoce cables por nombre o por interfaz, aunque estén renombrados', () => {
  assert.equal(isCableLabel('CABLE Input (VB-Audio Virtual Cable)'), true);
  assert.equal(isCableLabel('Discord (VB-Audio Virtual Cable)'), true);
  assert.equal(isCableLabel('CABLE-A Input (VB-Audio Cable A)'), true);
  assert.equal(isCableLabel('BlackHole 2ch (Virtual)'), true);
  assert.equal(isCableLabel('Altavoces (Realtek(R) Audio)'), false);
  assert.equal(isCableLabel('Altavoces (NVIDIA Virtual Audio Device)'), false);
  assert.equal(isCableLabel('Hi-Fi Cable Input (VB-Audio Hi-Fi Cable)'), true);
  assert.equal(isCableLabel(''), false);
});

test('Voicemeeter no es un cable: es un mezclador que manda su entrada a los parlantes', () => {
  assert.equal(isCableLabel('Voicemeeter Input (VB-Audio Voicemeeter VAIO)'), false);
  const list = [dev('audiooutput', 'v', 'Voicemeeter Input (VB-Audio Voicemeeter VAIO)')];
  assert.deepEqual(classifyDevices(list).cables, []);
});

test('cada cable conoce la otra punta, por donde se comprueba que el audio llega', () => {
  assert.deepEqual(classifyDevices(REAL).cables.map((d) => d.otherEnd), ['m2', 'm2']);
  const two = [
    dev('audiooutput', 'a', 'CABLE-A Input (VB-Audio Cable A)'),
    dev('audiooutput', 'b', 'Discord (VB-Audio Cable B)'),
    dev('audioinput', 'bo', 'CABLE-B Output (VB-Audio Cable B)'),
    dev('audioinput', 'bh', 'BlackHole 2ch (Virtual)'),
    dev('audiooutput', 'h', 'BlackHole 2ch (Virtual)'),
  ];
  assert.deepEqual(classifyDevices(two).cables.map((d) => d.otherEnd), [null, 'bo', 'bh']);
});

const MAC = [
  dev('audioinput', 'default', 'Default - MacBook Pro Microphone (Built-in)'),
  dev('audioinput', 'i16', 'BlackHole 16ch (Virtual)'),
  dev('audioinput', 'i2', 'BlackHole 2ch (Virtual)'),
  dev('audioinput', 'ivb', 'VB-Cable (Virtual)'),
  dev('audioinput', 'mic', 'MacBook Pro Microphone (Built-in)'),
  dev('audiooutput', 'default', 'Default - MacBook Pro Speakers (Built-in)'),
  dev('audiooutput', 'o2', 'BlackHole 2ch (Virtual)'),
  dev('audiooutput', 'o16', 'BlackHole 16ch (Virtual)'),
  dev('audiooutput', 'ovb', 'VB-Cable (Virtual)'),
  dev('audiooutput', 'spk', 'MacBook Pro Speakers (Built-in)'),
];

test('en Mac todos los cables terminan en (Virtual), y cada uno encuentra su propia punta', () => {
  assert.deepEqual(
    classifyDevices(MAC).cables.map((d) => [d.deviceId, d.otherEnd]),
    [['o2', 'i2'], ['o16', 'i16'], ['ovb', 'ivb']],
  );
});

test('en Mac ningún cable se ofrece como micrófono ni como monitor', () => {
  const { mics, monitors, defaultMic } = classifyDevices(MAC);
  assert.deepEqual(mics.map((d) => d.deviceId), ['mic']);
  assert.deepEqual(monitors.map((d) => d.deviceId), ['spk']);
  assert.equal(defaultMic.deviceId, 'mic');
});

test('la salida del cable y las entradas genéricas no se ofrecen como micrófono', () => {
  assert.deepEqual(classifyDevices(REAL).mics.map((d) => d.deviceId), ['m1']);
});

test('aire ofrece solo cables y monitor nunca los ofrece', () => {
  const { cables, monitors } = classifyDevices(REAL);
  assert.deepEqual(cables.map((d) => d.deviceId), ['s2', 's3']);
  assert.deepEqual(monitors.map((d) => d.deviceId), ['s1']);
});

test('detecta si la salida por defecto quedó en el cable', () => {
  assert.equal(classifyDevices(REAL).defaultOutputIsCable, false);
  const moved = REAL.map((d) => (d.kind === 'audiooutput' && d.deviceId === 'default'
    ? { ...d, label: 'Predeterminado - CABLE Input (VB-Audio Virtual Cable)' } : d));
  assert.equal(classifyDevices(moved).defaultOutputIsCable, true);
});

test('informa qué micrófono concreto es el predeterminado, salvo que sea el cable', () => {
  assert.equal(classifyDevices(REAL).defaultMic.deviceId, 'm1');
  const loop = REAL.map((d) => (d.kind === 'audioinput' && d.deviceId === 'default'
    ? { ...d, label: 'Predeterminado - CABLE Output (VB-Audio Virtual Cable)' } : d));
  assert.equal(classifyDevices(loop).defaultMic, null);
});

test('entre varios cables prefiere CABLE Input', () => {
  assert.equal(preferredCable(classifyDevices(REAL).cables).deviceId, 's3');
  assert.equal(preferredCable([]), null);
});

test('reencuentra un dispositivo por id, por nombre o por nombre sin el prefijo de puerto', () => {
  const list = [dev('audioinput', 'x9', 'Micrófono (2- USB Microphone)'), dev('audioinput', 'x8', 'Micrófono (HyperX)')];
  assert.equal(findDevice({ id: 'x8', label: 'otro' }, list).deviceId, 'x8');
  assert.equal(findDevice({ id: 'viejo', label: 'Micrófono (HyperX)' }, list).deviceId, 'x8');
  assert.equal(findDevice({ id: 'viejo', label: 'Micrófono (USB Microphone)' }, list).deviceId, 'x9');
  assert.equal(findDevice({ id: 'viejo', label: 'Micrófono (Otro)' }, list), null);
  assert.equal(findDevice(null, list), null);
});

test('si dos dispositivos coinciden sin el prefijo, no adivina', () => {
  const list = [dev('audioinput', 'a', 'Micrófono (2- USB Microphone)'), dev('audioinput', 'b', 'Micrófono (3- USB Microphone)')];
  assert.equal(findDevice({ id: 'viejo', label: 'Micrófono (USB Microphone)' }, list), null);
});

test('cada sistema tiene su cable y su descarga oficial', () => {
  assert.equal(cableInfo('win32').url, 'https://vb-audio.com/Cable/');
  assert.equal(cableInfo('darwin').name, 'BlackHole');
});
