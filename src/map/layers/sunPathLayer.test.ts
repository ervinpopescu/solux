// @vitest-environment node
import type { CustomRenderMethodInput, MapLibreMap } from 'maplibre-gl';
import { computeSolarTimes } from '../../solar/calc';
import { linkProgram } from './linkProgram';
import { createShadowLayer } from './shadowLayer';
import { createSunPathLayer } from './sunPathLayer';

const attrs = { a_pos: 2, a_corner: 5, a_clip: 7 };

class FakeGL {
  VERTEX_SHADER = 1;
  FRAGMENT_SHADER = 2;
  createShader = vi.fn(() => Symbol('shader'));
  shaderSource = vi.fn();
  compileShader = vi.fn();
  getShaderParameter = vi.fn(() => true);
  getShaderInfoLog = () => 'compile failed';
  deleteShader = vi.fn();
  createProgram = vi.fn(() => Symbol('program'));
  attachShader = vi.fn();
  linkProgram = vi.fn();
  getProgramParameter = vi.fn(() => true);
  getProgramInfoLog = () => 'link failed';
  deleteProgram = vi.fn();
  getAttribLocation = (_program: unknown, name: keyof typeof attrs) => attrs[name];
  getUniformLocation = vi.fn();
  createBuffer = () => ({});
  bindBuffer = vi.fn();
  bufferData = vi.fn();
  deleteBuffer = vi.fn();
  useProgram = vi.fn();
  uniformMatrix4fv = vi.fn();
  uniform1f = vi.fn();
  uniform2f = vi.fn();
  uniform4f = vi.fn();
  bindVertexArray = vi.fn();
  enable = vi.fn();
  disable = vi.fn();
  depthMask = vi.fn();
  blendFunc = vi.fn();
  vertexAttribPointer = vi.fn();
  stencilMask = vi.fn();
  clearStencil = vi.fn();
  clear = vi.fn();
  stencilFunc = vi.fn();
  stencilOp = vi.fn();
  colorMask = vi.fn();
  depthFunc = vi.fn();
  enabled = new Set<number>();
  draws: number[][] = [];
  enableVertexAttribArray = (index: number) => this.enabled.add(index);
  disableVertexAttribArray = vi.fn((index: number) => this.enabled.delete(index));
  drawArrays = () => this.draws.push([...this.enabled]);
}

const pin = { lat: 0, lng: 0 };
const day = new Date('2024-06-21T00:00:00Z');
const map = { getPitch: () => 45, getZoom: () => 15 } as MapLibreMap;

const frame = {
  defaultProjectionData: { mainMatrix: new Float32Array(16) },
} as CustomRenderMethodInput;

function setup() {
  vi.stubGlobal('WebGL2RenderingContext', FakeGL);
  const gl = new FakeGL();
  return { gl, context: gl as unknown as WebGL2RenderingContext };
}

function expectShadersReleased(gl: FakeGL) {
  expect(gl.createShader).toHaveBeenCalledTimes(2);
  expect(gl.deleteShader).toHaveBeenCalledTimes(2);
  for (const shader of gl.createShader.mock.results) {
    expect(gl.deleteShader).toHaveBeenCalledWith(shader.value);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([true, false])('releases each sun path shader and program once (linked: %s)', (linked) => {
  const { gl, context } = setup();
  if (!linked) vi.spyOn(console, 'error').mockImplementation(() => {});
  gl.getProgramParameter.mockReturnValue(linked);
  const { customLayer } = createSunPathLayer(pin, day, computeSolarTimes(pin, day));

  customLayer.onAdd!(map, context);
  expect(gl.deleteProgram).toHaveBeenCalledTimes(linked ? 0 : 1);

  customLayer.onRemove!(map, context);
  expectShadersReleased(gl);
  expect(gl.deleteProgram).toHaveBeenCalledExactlyOnceWith(gl.createProgram.mock.results[0].value);
});

it('disables both arc attributes after the last draw on the shared vertex array', () => {
  const { gl, context } = setup();
  const { customLayer } = createSunPathLayer(pin, day, computeSolarTimes(pin, day));
  customLayer.onAdd!(map, context);
  customLayer.render(context, frame);

  expect(gl.draws.at(-1)).toEqual([attrs.a_pos, attrs.a_corner]);
  expect(gl.disableVertexAttribArray).toHaveBeenCalledWith(attrs.a_pos);
  expect(gl.disableVertexAttribArray).toHaveBeenCalledWith(attrs.a_corner);
  expect(gl.enabled.size).toBe(0);
});

it.each([
  { altitude: Math.PI / 4, draws: [[attrs.a_pos], [attrs.a_clip]] },
  { altitude: -Math.PI / 4, draws: [[attrs.a_clip]] },
])(
  'clears shadow attributes between passes and on return at altitude $altitude',
  ({ altitude, draws }) => {
    const { gl, context } = setup();
    const layer = createShadowLayer(pin);
    layer.setBuildings([{ ring: [0, 0, 1, 0, 0, 1], tris: [0, 1, 2], height: 10 }]);
    layer.setSun(0, altitude);
    layer.customLayer.onAdd!(map, context);
    layer.customLayer.render(context, frame);

    expect(gl.draws).toEqual(draws);
    expect(gl.enabled.size).toBe(0);
  },
);

it('releases both shaders if fragment compilation fails', () => {
  const { gl, context } = setup();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  gl.getShaderParameter.mockReturnValueOnce(true).mockReturnValueOnce(false);

  expect(linkProgram(context, 'vertex', 'fragment')).toBeNull();
  expect(gl.createProgram).not.toHaveBeenCalled();
  expectShadersReleased(gl);
});

it('releases the mask and failed wash program once if the second link fails', () => {
  const { gl, context } = setup();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  gl.getProgramParameter.mockReturnValueOnce(true).mockReturnValueOnce(false);
  const { customLayer } = createShadowLayer(pin);

  customLayer.onAdd!(map, context);
  expect(gl.createProgram).toHaveBeenCalledTimes(2);
  for (const program of gl.createProgram.mock.results) {
    expect(gl.deleteProgram).toHaveBeenCalledWith(program.value);
  }
  customLayer.onRemove!(map, context);
  expect(gl.deleteProgram).toHaveBeenCalledTimes(2);
});
